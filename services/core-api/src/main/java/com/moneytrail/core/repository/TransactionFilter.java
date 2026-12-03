package com.moneytrail.core.repository;

/**
 * Filter criteria for the transaction intelligence table. All fields are optional;
 * {@code null} (or a blank search) means "do not constrain on this field".
 */
public record TransactionFilter(
    String search,
    String status,
    String txType,
    String channel,
    Boolean flagged,
    Boolean synthetic,
    String scenarioId
) {
    public static TransactionFilter empty() {
        return new TransactionFilter(null, null, null, null, null, null, null);
    }
}
