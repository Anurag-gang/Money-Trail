package com.moneytrail.core.service;

public record GraphQuery(
    String accountId,
    String search,
    String riskTier,
    String backend,
    int limit
) {
}
