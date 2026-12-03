package com.moneytrail.core.web.dto;

import com.moneytrail.core.domain.Transaction;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

public record TransactionResponse(
    UUID id,
    String idempotencyKey,
    UUID senderAccountId,
    String senderAccountNumber,
    UUID receiverAccountId,
    String receiverAccountNumber,
    BigDecimal amount,
    String currency,
    String txType,
    String channel,
    String status,
    OffsetDateTime txTimestamp,
    BigDecimal riskScore,
    boolean isFlagged,
    boolean isSynthetic,
    String datasetSource,
    UUID scenarioId,
    String description,
    OffsetDateTime createdAt
) {
    public static TransactionResponse from(Transaction tx) {
        return new TransactionResponse(
            tx.getId(),
            tx.getIdempotencyKey(),
            tx.getSenderAccount().getId(),
            tx.getSenderAccount().getAccountNumber(),
            tx.getReceiverAccount().getId(),
            tx.getReceiverAccount().getAccountNumber(),
            tx.getAmount(),
            tx.getCurrency(),
            tx.getTxType(),
            tx.getChannel(),
            tx.getStatus(),
            tx.getTxTimestamp() == null ? null : tx.getTxTimestamp().atOffset(ZoneOffset.UTC),
            tx.getRiskScore(),
            tx.isFlagged(),
            tx.isSynthetic(),
            tx.getDatasetSource(),
            tx.getScenario() == null ? null : tx.getScenario().getId(),
            tx.getDescription(),
            tx.getCreatedAt() == null ? null : tx.getCreatedAt().atOffset(ZoneOffset.UTC)
        );
    }
}
