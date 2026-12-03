package com.moneytrail.core.web.dto;

import java.time.Instant;
import java.util.UUID;

public record CaseResponse(
    UUID id,
    String caseId,
    String caseNumber,
    String title,
    String description,
    String status,
    String priority,
    boolean synthetic,
    Instant createdAt
) {
}
