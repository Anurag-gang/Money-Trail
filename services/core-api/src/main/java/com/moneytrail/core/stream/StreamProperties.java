package com.moneytrail.core.stream;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Tunables for the SSE event stream and its Redis replay buffer.
 *
 * <p>The buffer is a Redis Stream trimmed to {@code bufferMaxLength} entries. Clients reconnect with
 * {@code Last-Event-ID}; the matching entry is located by {@code eventId} and everything after it is
 * replayed. When the cursor is unknown the most recent {@code replayTail} events are sent instead.</p>
 */
@ConfigurationProperties(prefix = "app.stream")
public record StreamProperties(
    String bufferKey,
    Integer bufferMaxLength,
    Integer dedupTtlSeconds,
    Integer heartbeatMs,
    Integer maxConnections,
    Integer replayTail,
    Integer replayLimit,
    Integer emitterTimeoutMs
) {

    public StreamProperties {
        bufferKey = isBlank(bufferKey) ? "moneytrail:events" : bufferKey.trim();
        bufferMaxLength = positiveOr(bufferMaxLength, 2_000);
        dedupTtlSeconds = positiveOr(dedupTtlSeconds, 3_600);
        heartbeatMs = positiveOr(heartbeatMs, 20_000);
        maxConnections = positiveOr(maxConnections, 500);
        replayTail = positiveOr(replayTail, 25);
        replayLimit = positiveOr(replayLimit, 200);
        emitterTimeoutMs = emitterTimeoutMs == null || emitterTimeoutMs < 0 ? 0 : emitterTimeoutMs;
    }

    private static int positiveOr(Integer value, int fallback) {
        return value == null || value <= 0 ? fallback : value;
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
