package com.moneytrail.core.web.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import java.math.BigDecimal;
import java.util.Map;

public record DetectionRuleUpdateRequest(
    @DecimalMin(value = "0.0", message = "Weight must be non-negative")
    @DecimalMax(value = "100.0", message = "Weight must not exceed 100")
    BigDecimal weight,

    @DecimalMin(value = "0.0", message = "Threshold must be non-negative")
    BigDecimal threshold,

    Map<String, Object> thresholdConfig,

    Boolean enabled,

    Boolean isEnabled
) {
    public Boolean resolvedEnabled() {
        return isEnabled != null ? isEnabled : enabled;
    }
}
