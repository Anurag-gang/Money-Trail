package com.moneytrail.core.web.dto;

import com.moneytrail.core.domain.Account;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

public record AccountResponse(
    UUID id,
    UUID customerId,
    String accountNumber,
    String accountType,
    String currency,
    BigDecimal balance,
    String status,
    BigDecimal riskScore,
    String riskTier,
    boolean isSynthetic,
    OffsetDateTime lastActivityAt,
    OffsetDateTime createdAt,
    OffsetDateTime updatedAt
) {
    public static AccountResponse from(Account a) {
        return new AccountResponse(
            a.getId(), a.getCustomer().getId(), a.getAccountNumber(),
            a.getAccountType(), a.getCurrency(), a.getBalance(),
            a.getStatus(), a.getRiskScore(), a.getRiskTier(),
            a.isSynthetic(),
            a.getLastActivityAt() == null ? null : a.getLastActivityAt().atOffset(ZoneOffset.UTC),
            a.getCreatedAt() == null ? null : a.getCreatedAt().atOffset(ZoneOffset.UTC),
            a.getUpdatedAt() == null ? null : a.getUpdatedAt().atOffset(ZoneOffset.UTC)
        );
    }
}
