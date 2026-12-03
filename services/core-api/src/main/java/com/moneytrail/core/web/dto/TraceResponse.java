package com.moneytrail.core.web.dto;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record TraceResponse(
    String sourceAccount,
    String targetAccount,
    int maxDepth,
    BigDecimal minAmount,
    int hopCount,
    int transactionCount,
    BigDecimal grossVolume,
    BigDecimal uniqueTransactionSum,
    BigDecimal estimatedFundFlow,
    List<List<String>> cycles,
    List<TraceAccount> intermediaries,
    List<RepeatedTransfer> repeatedTransfers,
    List<TracePath> paths,
    List<TraceAccount> nodes,
    List<TraceEdge> edges
) {
    public record TraceAccount(
        UUID id,
        String accountNumber,
        String accountType,
        BigDecimal riskScore,
        String riskTier,
        boolean synthetic,
        int inDegree,
        int outDegree,
        String role
    ) {
    }

    public record TraceEdge(
        UUID id,
        String source,
        String target,
        BigDecimal amount,
        String currency,
        Instant txTimestamp,
        BigDecimal riskScore,
        boolean flagged,
        boolean synthetic
    ) {
    }

    public record RepeatedTransfer(
        String senderAccount,
        String receiverAccount,
        int count,
        BigDecimal totalAmount
    ) {
    }

    public record TracePath(
        List<String> accounts,
        BigDecimal amount
    ) {
    }

    public static TraceResponse empty(String sourceAccount, String targetAccount, int maxDepth, BigDecimal minAmount) {
        BigDecimal zero = BigDecimal.ZERO.setScale(2, RoundingMode.HALF_UP);
        return new TraceResponse(
            sourceAccount,
            targetAccount,
            maxDepth,
            minAmount,
            0,
            0,
            zero,
            zero,
            zero,
            List.of(),
            List.of(),
            List.of(),
            List.of(),
            List.of(),
            List.of()
        );
    }
}
