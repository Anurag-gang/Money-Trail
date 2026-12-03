package com.moneytrail.core.web.dto;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

public record DetectionMetricsResponse(
    UUID modelVersionId,
    String versionTag,
    String modelType,
    Instant trainedAt,
    double precision,
    double recall,
    double f1,
    double falsePositiveRate,
    ConfusionMatrix confusionMatrix,
    Map<String, Object> splitMetadata,
    long totalEvaluated,
    long flaggedCount,
    Map<String, Long> severityBreakdown
) {
    public record ConfusionMatrix(
        long truePositives,
        long falsePositives,
        long trueNegatives,
        long falseNegatives
    ) {}
}
