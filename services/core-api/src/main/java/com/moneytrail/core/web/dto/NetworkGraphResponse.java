package com.moneytrail.core.web.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record NetworkGraphResponse(
    String backend,
    int nodeCount,
    int edgeCount,
    List<NetworkNode> nodes,
    List<NetworkEdge> edges
) {
    public record NetworkNode(
        UUID id,
        String accountNumber,
        String accountType,
        BigDecimal riskScore,
        String riskTier,
        boolean synthetic,
        int inDegree,
        int outDegree,
        int degree
    ) {
    }

    public record NetworkEdge(
        UUID id,
        String source,
        String target,
        String senderAccountNumber,
        String receiverAccountNumber,
        BigDecimal amount,
        String currency,
        Instant txTimestamp,
        BigDecimal riskScore,
        boolean flagged,
        boolean synthetic
    ) {
    }
}
