package com.moneytrail.core.web.dto;

public record GraphRebuildResponse(
    String status,
    String backend,
    int nodeCount,
    int edgeCount,
    boolean idempotent
) {
}
