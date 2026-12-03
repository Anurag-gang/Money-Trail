package com.moneytrail.core.web.dto;

import java.time.Instant;
import java.util.UUID;

public record UserProfileResponse(
    UUID id,
    String username,
    String email,
    String fullName,
    String role,
    boolean isActive,
    Instant lastLoginAt,
    Instant createdAt
) {}
