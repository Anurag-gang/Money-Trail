package com.moneytrail.core.web.dto;

import com.moneytrail.core.domain.DetectionRule;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

public record DetectionRuleResponse(
    UUID id,
    String ruleCode,
    String name,
    String patternCategory,
    String description,
    String severity,
    BigDecimal weight,
    Map<String, Object> thresholdConfig,
    boolean isEnabled,
    int version,
    Instant updatedAt
) {
    public static DetectionRuleResponse from(DetectionRule rule) {
        return new DetectionRuleResponse(
            rule.getId(),
            rule.getRuleCode(),
            rule.getName(),
            rule.getPatternCategory(),
            rule.getDescription(),
            rule.getSeverity(),
            rule.getWeight(),
            rule.getThresholdConfig(),
            rule.isEnabled(),
            rule.getVersion(),
            rule.getUpdatedAt()
        );
    }
}
