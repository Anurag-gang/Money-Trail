package com.moneytrail.core.web.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public record CaseDetailResponse(
    UUID id,
    String caseId,
    String caseNumber,
    String title,
    String description,
    String status,
    String priority,
    String findings,
    UUID assignedTo,
    boolean synthetic,
    Instant closedAt,
    Instant createdAt,
    Instant updatedAt,
    List<NoteItem> notes,
    List<AccountItem> accounts,
    List<TransactionItem> transactions,
    List<EventItem> events
) {
    public record NoteItem(
        UUID id,
        String content,
        String noteType,
        String authorUsername,
        Instant createdAt
    ) {}

    public record AccountItem(
        UUID id,
        UUID accountId,
        String accountNumber,
        String roleInCase,
        String riskTier,
        BigDecimal riskScore,
        String notes,
        Instant createdAt
    ) {}

    public record TransactionItem(
        UUID id,
        UUID transactionId,
        String senderAccountNumber,
        String receiverAccountNumber,
        BigDecimal amount,
        String currency,
        String evidenceTag,
        String notes,
        Instant createdAt
    ) {}

    public record EventItem(
        UUID id,
        String eventType,
        Map<String, Object> payload,
        Instant createdAt
    ) {}
}
