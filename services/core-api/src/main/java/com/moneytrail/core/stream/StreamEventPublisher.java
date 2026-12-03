package com.moneytrail.core.stream;

/** Application-facing entry point for emitting a real-time event. */
public interface StreamEventPublisher {

    /**
     * Publishes an event without blocking the caller. Implementations must not throw: a broken broker
     * or Redis instance degrades the stream, it does not fail the business operation that emitted it.
     */
    void publish(StreamEvent event);
}
