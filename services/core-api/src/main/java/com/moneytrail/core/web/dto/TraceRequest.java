package com.moneytrail.core.web.dto;

import jakarta.validation.constraints.NotBlank;
import java.math.BigDecimal;

public record TraceRequest(
    @NotBlank(message = "sourceAccount is required")
    String sourceAccount,

    String targetAccount,

    Integer maxDepth,

    BigDecimal minAmount
) {
}
