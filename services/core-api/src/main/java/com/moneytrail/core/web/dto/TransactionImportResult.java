package com.moneytrail.core.web.dto;

import java.util.List;

/**
 * Outcome of a CSV or dataset import. {@code errors} is capped by the service so a
 * malformed file cannot produce an unbounded response body.
 */
public record TransactionImportResult(
    int imported,
    int skipped,
    int failed,
    List<String> errors
) {
}
