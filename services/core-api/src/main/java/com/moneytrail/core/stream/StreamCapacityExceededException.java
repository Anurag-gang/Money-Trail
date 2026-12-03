package com.moneytrail.core.stream;

/** Raised when the configured maximum number of concurrent SSE connections is reached. */
public class StreamCapacityExceededException extends RuntimeException {

    public StreamCapacityExceededException(int maxConnections) {
        super("Stream connection limit of " + maxConnections + " reached");
    }
}
