package com.moneytrail.core.web.dto;

import java.util.List;

public record BatchTransactionResponse(
    int requested,
    int created,
    List<TransactionResponse> transactions
) {
}
