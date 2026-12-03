package com.moneytrail.core.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Kafka wiring for the real-time event pipeline.
 *
 * <p>{@code enabled} defaults to {@code true} so a normal deployment streams through Kafka. Tests and
 * single-process development can set {@code app.kafka.enabled=false} (or {@code KAFKA_ENABLED=false})
 * to bypass the broker: events are then fanned out in-process and buffered in Redis only.</p>
 */
@ConfigurationProperties(prefix = "app.kafka")
public record AppKafkaProperties(
    String bootstrapServers,
    String topicPrefix,
    Boolean enabled
) {

    public AppKafkaProperties {
        bootstrapServers = isBlank(bootstrapServers) ? "kafka:29092" : bootstrapServers.trim();
        topicPrefix = isBlank(topicPrefix) ? "moneytrail" : topicPrefix.trim();
    }

    public boolean isEnabled() {
        return !Boolean.FALSE.equals(enabled);
    }

    /** Topic that carries every {@code StreamEvent} between producers and the SSE fan-out. */
    public String eventsTopic() {
        return topicPrefix + ".events";
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
