package com.moneytrail.core.web.dto;

public record AuthResponse(
    String accessToken,
    String tokenType,
    long expiresIn,
    UserProfileResponse user
) {}
