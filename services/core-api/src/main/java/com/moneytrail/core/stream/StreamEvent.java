package com.moneytrail.core.stream;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Immutable envelope for every real-time event published to the pipeline.
 *
 * <p>{@code eventId} is the SSE {@code id:} field and the deduplication key. It is generated when the
 * event is created so retries, Kafka redeliveries, and reconnects can all be de-duplicated by the same
 * value on the server and by the browser (which echoes it back as {@code Last-Event-ID}).</p>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record StreamEvent(
    String eventId,
    String type,
    Instant occurredAt,
    String aggregateType,
    String aggregateId,
    String severity,
    Map<String, Object> payload
) {

    public StreamEvent {
        eventId = isBlank(eventId) ? UUID.randomUUID().toString() : eventId.trim();
        if (isBlank(type)) {
            throw new IllegalArgumentException("StreamEvent type must not be blank");
        }
        occurredAt = occurredAt == null ? Instant.now() : occurredAt;
        payload = payload == null
            ? Map.of()
            : Collections.unmodifiableMap(new LinkedHashMap<>(payload));
    }

    public static StreamEvent of(
        String type,
        String aggregateType,
        String aggregateId,
        String severity,
        Map<String, Object> payload
    ) {
        return new StreamEvent(null, type, Instant.now(), aggregateType, aggregateId, severity, payload);
    }

    public static StreamEvent of(String type, String aggregateType, String aggregateId) {
        return of(type, aggregateType, aggregateId, "INFO", Map.of());
    }

    public StreamEvent withEventId(String newEventId) {
        return new StreamEvent(newEventId, type, occurredAt, aggregateType, aggregateId, severity, payload);
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
