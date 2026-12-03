package com.moneytrail.core.web.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.UUID;

public record TransactionRequest(
    UUID senderAccountId,

    UUID receiverAccountId,

    @Size(max = 64) String senderAccountNumber,

    @Size(max = 64) String receiverAccountNumber,

    @NotNull(message = "Amount is required")
    @DecimalMin(value = "0.01", message = "Amount must be greater than zero")
    BigDecimal amount,

    @Pattern(regexp = "^[A-Z]{3}$", message = "Currency must be a 3-letter ISO code")
    String currency,

    @Pattern(regexp = "^(TRANSFER|WIRE|ACH|CASH_OUT|CASH_IN|PAYMENT|DEBIT)$",
        message = "Invalid transaction type")
    String txType,

    @Pattern(regexp = "^(API|WEB|MOBILE|WIRE|CSV_IMPORT|SIMULATION|DATASET_IMPORT)$",
        message = "Invalid channel")
    String channel,

    OffsetDateTime txTimestamp,

    @Size(max = 500) String description,

    UUID scenarioId,

    @Size(max = 128) String idempotencyKey,

    Boolean isSynthetic
) {
    public TransactionRequest {
        if (currency == null || currency.isBlank()) currency = "USD";
        if (txType == null || txType.isBlank()) txType = "TRANSFER";
        if (channel == null || channel.isBlank()) channel = "API";
        if (txTimestamp == null) txTimestamp = OffsetDateTime.now();
        if (isSynthetic == null) isSynthetic = false;
    }
}
