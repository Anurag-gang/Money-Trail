package com.moneytrail.core.web.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CaseRequest(
    @NotBlank(message = "Case title is required")
    @Size(max = 255) String title,

    @Size(max = 10_000) String description,

    String priority
) {
}
