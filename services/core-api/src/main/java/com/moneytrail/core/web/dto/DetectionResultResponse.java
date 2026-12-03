package com.moneytrail.core.web.dto;

import com.moneytrail.core.domain.DetectionResult;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public record DetectionResultResponse(
    UUID id,
    UUID transactionId,
    UUID accountId,
    String accountNumber,
    UUID modelVersionId,
    BigDecimal riskScore,
    String severity,
    BigDecimal ruleScore,
    BigDecimal anomalyScore,
    BigDecimal mlProbability,
    BigDecimal graphScore,
    List<String> triggeredRules,
    Map<String, Object> supportingEvidence,
    int latencyMs,
    boolean isSynthetic,
    Instant detectedAt,
    Instant createdAt
) {
    public static DetectionResultResponse from(DetectionResult r) {
        return new DetectionResultResponse(
            r.getId(),
            r.getTransaction() != null ? r.getTransaction().getId() : null,
            r.getAccount().getId(),
            r.getAccount().getAccountNumber(),
            r.getModelVersion() != null ? r.getModelVersion().getId() : null,
            r.getRiskScore(),
            r.getSeverity(),
            r.getRuleScore(),
            r.getAnomalyScore(),
            r.getMlProbability(),
            r.getGraphScore(),
            r.getTriggeredRules(),
            r.getSupportingEvidence(),
            r.getLatencyMs(),
            r.isSynthetic(),
            r.getDetectedAt(),
            r.getCreatedAt()
        );
    }
}
