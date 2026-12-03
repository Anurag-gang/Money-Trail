package com.moneytrail.core.stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

class StreamEventTest {

    private final ObjectMapper objectMapper = new ObjectMapper()
        .registerModule(new JavaTimeModule())
        // Spring Boot disables numeric timestamps; match that so the test exercises the real format.
        .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    @Test
    void generatesEventIdAndTimestampWhenMissing() {
        StreamEvent event = StreamEvent.of("transaction.created", "transaction", "txn-1");

        assertThat(event.eventId()).isNotBlank();
        assertThat(event.occurredAt()).isNotNull();
        assertThat(event.payload()).isEmpty();
        assertThat(event.severity()).isEqualTo("INFO");
    }

    @Test
    void rejectsBlankType() {
        assertThatThrownBy(() -> StreamEvent.of("  ", "transaction", "txn-1"))
            .isInstanceOf(IllegalArgumentException.class)
            .hasMessageContaining("type");
    }

    @Test
    void roundTripsThroughJson() throws Exception {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("amount", 1250.75);
        payload.put("currency", "USD");
        payload.put("flagged", true);
        StreamEvent event = new StreamEvent(
            "evt-42",
            "transaction.flagged",
            Instant.parse("2026-01-02T03:04:05Z"),
            "transaction",
            "txn-42",
            "HIGH",
            payload
        );

        String json = objectMapper.writeValueAsString(event);
        StreamEvent decoded = objectMapper.readValue(json, StreamEvent.class);

        assertThat(decoded).isEqualTo(event);
        assertThat(json).contains("\"eventId\":\"evt-42\"");
        assertThat(json).contains("\"occurredAt\":\"2026-01-02T03:04:05Z\"");
    }

    @Test
    void copiesPayloadDefensively() {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("amount", 10);
        StreamEvent event = StreamEvent.of("transaction.created", "transaction", "txn-1", "LOW", payload);

        payload.put("amount", 999);

        assertThat(event.payload()).containsEntry("amount", 10);
        assertThatThrownBy(() -> event.payload().put("x", 1))
            .isInstanceOf(UnsupportedOperationException.class);
    }

    @Test
    void withEventIdReplacesOnlyTheIdentifier() {
        StreamEvent event = StreamEvent.of("transaction.created", "transaction", "txn-1");

        StreamEvent renamed = event.withEventId("evt-fixed");

        assertThat(renamed.eventId()).isEqualTo("evt-fixed");
        assertThat(renamed.type()).isEqualTo(event.type());
        assertThat(renamed.occurredAt()).isEqualTo(event.occurredAt());
    }
}
