package com.moneytrail.core.stream;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@SpringBootTest
@ActiveProfiles("test")
class EventStreamServiceIT {

    @Autowired
    private EventStreamService streamService;

    @Autowired
    private StringRedisTemplate redis;

    @Autowired
    private StreamProperties properties;

    @BeforeEach
    void clearBuffer() {
        redis.delete(properties.bufferKey());
    }

    @AfterEach
    void closeSubscriptions() {
        streamService.closeAll();
        redis.delete(properties.bufferKey());
    }

    @Test
    void buffersEventsAndReplaysEverythingAfterTheCursor() {
        StreamEvent first = event("txn.created", "txn-1");
        StreamEvent second = event("txn.created", "txn-2");
        StreamEvent third = event("txn.flagged", "txn-3");

        streamService.publishLocal(first);
        streamService.publishLocal(second);
        streamService.publishLocal(third);

        assertThat(streamService.replayFor(first.eventId()))
            .extracting(StreamEvent::eventId)
            .containsExactly(second.eventId(), third.eventId());
    }

    @Test
    void storesAnEventOnlyOnceEvenWhenRedelivered() {
        StreamEvent event = event("txn.created", "txn-1");

        streamService.publishLocal(event);
        streamService.publishLocal(event);

        assertThat(streamService.replayFor(null))
            .extracting(StreamEvent::eventId)
            .containsExactly(event.eventId());
    }

    @Test
    void unknownCursorFallsBackToTheRecentTail() {
        StreamEvent first = event("txn.created", "txn-1");
        StreamEvent second = event("txn.created", "txn-2");
        streamService.publishLocal(first);
        streamService.publishLocal(second);

        assertThat(streamService.replayFor("evt-does-not-exist"))
            .extracting(StreamEvent::eventId)
            .containsExactly(first.eventId(), second.eventId());
    }

    @Test
    void liveSubscriberReceivesEachEventOnce() {
        RecordingEmitter emitter = new RecordingEmitter();
        streamService.subscribe(emitter, null);

        StreamEvent event = event("txn.flagged", "txn-9");
        streamService.publishLocal(event);
        streamService.publishLocal(event);

        assertThat(emitter.eventIds()).containsExactly(event.eventId());
        assertThat(emitter.parts()).anyMatch(part ->
            part instanceof String text && text.contains("event:txn.flagged"));
        assertThat(streamService.activeSubscriptions()).isEqualTo(1);
    }

    @Test
    void subscriberReplaysBufferedEventsAfterTheCursor() {
        StreamEvent first = event("txn.created", "txn-1");
        StreamEvent second = event("txn.created", "txn-2");
        streamService.publishLocal(first);
        streamService.publishLocal(second);

        RecordingEmitter emitter = new RecordingEmitter();
        streamService.subscribe(emitter, first.eventId());

        assertThat(emitter.eventIds()).containsExactly(second.eventId());
    }

    private static StreamEvent event(String type, String aggregateId) {
        return StreamEvent.of(type, "transaction", aggregateId, "HIGH", Map.of("aggregateId", aggregateId));
    }

    /** Captures the raw SSE chunks so replay/live delivery can be asserted without an HTTP client. */
    private static final class RecordingEmitter extends SseEmitter {

        private final List<Object> parts = new CopyOnWriteArrayList<>();

        @Override
        public void send(SseEventBuilder builder) {
            builder.build().forEach(part -> parts.add(part.getData()));
        }

        private List<Object> parts() {
            return parts;
        }

        private List<String> eventIds() {
            return parts.stream()
                .filter(String.class::isInstance)
                .map(String.class::cast)
                .filter(text -> text.startsWith("id:"))
                .map(text -> text.substring("id:".length()).split("\n", 2)[0].trim())
                .toList();
        }
    }
}
