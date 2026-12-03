package com.moneytrail.core.web.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record DemoTraceResponse(
    boolean isSynthetic,
    String disclaimer,
    String sourceAccountNumber,
    BigDecimal grossVolume,
    BigDecimal uniqueTransactionSum,
    BigDecimal estimatedFundFlow,
    int hopCount,
    boolean hasCircularPattern,
    List<TraceNode> nodes,
    List<TraceEdge> edges
) {
    public record TraceNode(
        UUID id,
        String accountNumber,
        String accountType,
        BigDecimal riskScore,
        String riskTier,
        String roleInTrace
    ) {}

    public record TraceEdge(
        UUID id,
        UUID sourceAccountId,
        UUID targetAccountId,
        String sourceAccountNumber,
        String targetAccountNumber,
        BigDecimal amount,
        String currency,
        Instant txTimestamp,
        BigDecimal riskScore,
        boolean isFlagged
    ) {}
}
