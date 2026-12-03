package com.moneytrail.core.web.dto;

import jakarta.validation.constraints.NotBlank;

public record CaseStatusUpdateRequest(
    @NotBlank(message = "Status is required")
    String status,
    String reason,
    String findings
) {}
