package com.moneytrail.core.stream;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.data.domain.Range;
import org.springframework.data.redis.connection.RedisStreamCommands.XAddOptions;
import org.springframework.data.redis.connection.stream.MapRecord;
import org.springframework.data.redis.connection.stream.StreamRecords;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Fans {@link StreamEvent}s out to connected SSE clients and keeps a bounded Redis Stream so clients
 * that reconnect with {@code Last-Event-ID} can resume without gaps.
 *
 * <p>Delivery is at-least-once across the pipeline (Kafka redelivers, browsers retry), so every path
 * de-duplicates by {@code eventId}: once globally when an event enters the buffer, and once per
 * connection to avoid replay/live overlap.</p>
 */
@Service
public class EventStreamService {

    private static final Logger log = LoggerFactory.getLogger(EventStreamService.class);
    private static final int MAX_TRACKED_IDS_PER_CONNECTION = 4_096;

    private final StreamProperties properties;
    private final StringRedisTemplate redis;
    private final ObjectMapper objectMapper;
    private final Map<String, Subscription> subscriptions = new ConcurrentHashMap<>();

    public EventStreamService(
        StreamProperties properties,
        StringRedisTemplate redis,
        ObjectMapper objectMapper
    ) {
        this.properties = properties;
        this.redis = redis;
        this.objectMapper = objectMapper;
    }

    /**
     * Creates and registers an emitter, replaying buffered events after {@code lastEventId} (or the
     * recent tail when the cursor is blank/unknown).
     */
    public SseEmitter register(String lastEventId) {
        if (subscriptions.size() >= properties.maxConnections()) {
            throw new StreamCapacityExceededException(properties.maxConnections());
        }
        long timeout = properties.emitterTimeoutMs() == 0L ? 0L : properties.emitterTimeoutMs();
        SseEmitter emitter = new SseEmitter(timeout);
        subscribe(emitter, lastEventId);
        return emitter;
    }

    /** Registers an externally created emitter. Exposed for tests and alternative transports. */
    public void subscribe(SseEmitter emitter, String lastEventId) {
        Subscription subscription = new Subscription(UUID.randomUUID().toString(), emitter);
        subscriptions.put(subscription.id(), subscription);
        emitter.onCompletion(() -> subscriptions.remove(subscription.id(), subscription));
        emitter.onTimeout(() -> {
            subscriptions.remove(subscription.id(), subscription);
            emitter.complete();
        });
        emitter.onError(error -> subscriptions.remove(subscription.id(), subscription));

        synchronized (subscription) {
            sendReconnectHint(subscription);
            for (StreamEvent event : replayFor(lastEventId)) {
                send(subscription, event);
            }
        }
    }

    /**
     * Accepts an event from Kafka (or directly when Kafka is disabled), buffers it, and broadcasts it.
     * Safe to call with duplicates: the Redis dedup marker makes the second call a no-op.
     */
    public void publishLocal(StreamEvent event) {
        if (event == null) {
            return;
        }
        if (!markFirstDelivery(event.eventId())) {
            log.debug("Skipping duplicate stream event {}", event.eventId());
            return;
        }
        appendToBuffer(event);
        for (Subscription subscription : List.copyOf(subscriptions.values())) {
            send(subscription, event);
        }
    }

    /** Buffered events that follow {@code lastEventId}; recent tail when the cursor is absent/unknown. */
    public List<StreamEvent> replayFor(String lastEventId) {
        List<StreamEvent> buffered = bufferedEvents();
        if (buffered.isEmpty()) {
            return List.of();
        }
        List<StreamEvent> selected;
        if (lastEventId == null || lastEventId.isBlank()) {
            selected = tail(buffered, properties.replayTail());
        } else {
            int index = indexOf(buffered, lastEventId.trim());
            selected = index >= 0
                ? buffered.subList(index + 1, buffered.size())
                : tail(buffered, properties.replayTail());
        }
        return selected.size() > properties.replayLimit()
            ? List.copyOf(selected.subList(0, properties.replayLimit()))
            : List.copyOf(selected);
    }

    public int activeSubscriptions() {
        return subscriptions.size();
    }

    @Scheduled(fixedRateString = "${app.stream.heartbeat-ms:20000}")
    public void sendHeartbeat() {
        for (Subscription subscription : List.copyOf(subscriptions.values())) {
            synchronized (subscription) {
                try {
                    subscription.emitter().send(SseEmitter.event().comment("keepalive"));
                } catch (IOException | IllegalStateException ex) {
                    drop(subscription);
                }
            }
        }
    }

    @PreDestroy
    void closeAll() {
        for (Subscription subscription : List.copyOf(subscriptions.values())) {
            try {
                subscription.emitter().complete();
            } catch (RuntimeException ignored) {
                // Emitter already closed by the container.
            }
        }
        subscriptions.clear();
    }

    private void send(Subscription subscription, StreamEvent event) {
        synchronized (subscription) {
            if (!subscription.delivered().add(event.eventId())) {
                return;
            }
            trimDelivered(subscription);
            try {
                subscription.emitter().send(
                    SseEmitter.event()
                        .id(event.eventId())
                        .name(event.type())
                        .data(event, MediaType.APPLICATION_JSON)
                );
            } catch (IOException | IllegalStateException ex) {
                drop(subscription);
            }
        }
    }

    private void sendReconnectHint(Subscription subscription) {
        try {
            subscription.emitter().send(SseEmitter.event().reconnectTime(3_000));
        } catch (IOException | IllegalStateException ex) {
            drop(subscription);
        }
    }

    private void drop(Subscription subscription) {
        subscriptions.remove(subscription.id(), subscription);
        try {
            subscription.emitter().completeWithError(new IOException("SSE client disconnected"));
        } catch (RuntimeException ignored) {
            // Already completed.
        }
    }

    private boolean markFirstDelivery(String eventId) {
        try {
            Boolean added = redis.opsForValue().setIfAbsent(
                dedupKey(eventId),
                "1",
                Duration.ofSeconds(properties.dedupTtlSeconds())
            );
            return !Boolean.FALSE.equals(added);
        } catch (DataAccessException ex) {
            log.warn("Redis unavailable for stream dedup; delivering event {} anyway", eventId, ex);
            return true;
        }
    }

    private void appendToBuffer(StreamEvent event) {
        try {
            Map<String, String> fields = new LinkedHashMap<>();
            fields.put("eventId", event.eventId());
            fields.put("event", objectMapper.writeValueAsString(event));
            redis.opsForStream().add(
                StreamRecords.newRecord().in(properties.bufferKey()).ofMap(fields),
                XAddOptions.maxlen(properties.bufferMaxLength()).approximateTrimming(true)
            );
        } catch (JsonProcessingException | DataAccessException ex) {
            log.warn("Unable to append event {} to the replay buffer", event.eventId(), ex);
        }
    }

    private List<StreamEvent> bufferedEvents() {
        try {
            List<MapRecord<String, Object, Object>> records =
                redis.opsForStream().range(properties.bufferKey(), Range.unbounded());
            if (records == null || records.isEmpty()) {
                return List.of();
            }
            List<StreamEvent> events = new ArrayList<>(records.size());
            for (MapRecord<String, Object, Object> record : records) {
                Object json = record.getValue().get("event");
                if (json == null) {
                    continue;
                }
                try {
                    events.add(objectMapper.readValue(json.toString(), StreamEvent.class));
                } catch (JsonProcessingException ex) {
                    log.warn("Discarding unreadable buffered stream entry {}", record.getId(), ex);
                }
            }
            return events;
        } catch (DataAccessException ex) {
            log.warn("Redis unavailable for stream replay; serving live events only", ex);
            return List.of();
        }
    }

    private static int indexOf(List<StreamEvent> events, String eventId) {
        for (int i = events.size() - 1; i >= 0; i--) {
            if (eventId.equals(events.get(i).eventId())) {
                return i;
            }
        }
        return -1;
    }

    private static List<StreamEvent> tail(List<StreamEvent> events, int size) {
        int from = Math.max(0, events.size() - size);
        return events.subList(from, events.size());
    }

    private static void trimDelivered(Subscription subscription) {
        Set<String> delivered = subscription.delivered();
        if (delivered.size() <= MAX_TRACKED_IDS_PER_CONNECTION) {
            return;
        }
        Iterator<String> iterator = delivered.iterator();
        while (delivered.size() > MAX_TRACKED_IDS_PER_CONNECTION && iterator.hasNext()) {
            iterator.next();
            iterator.remove();
        }
    }

    private String dedupKey(String eventId) {
        return properties.bufferKey() + ":dedup:" + eventId;
    }

    private static final class Subscription {
        private final String id;
        private final SseEmitter emitter;
        private final Set<String> delivered = new LinkedHashSet<>();

        private Subscription(String id, SseEmitter emitter) {
            this.id = id;
            this.emitter = emitter;
        }

        private String id() {
            return id;
        }

        private SseEmitter emitter() {
            return emitter;
        }

        private Set<String> delivered() {
            return delivered;
        }
    }

    /** Convenience for tests: snapshot of the current subscriptions. */
    List<String> subscriptionIds() {
        return new CopyOnWriteArrayList<>(subscriptions.keySet());
    }
}
