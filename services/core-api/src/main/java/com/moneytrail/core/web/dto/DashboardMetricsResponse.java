package com.moneytrail.core.web.dto;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

public record DashboardMetricsResponse(
    long totalTransactions,
    long flaggedTransactions,
    long highRiskAccounts,
    long activeInvestigations,
    BigDecimal totalVolume,
    BigDecimal averageRiskScore,
    Map<String, Long> detectionDistribution,
    double transactionVelocity,
    List<AlertSummary> recentAlerts,
    SystemHealth systemHealth
) {
    public record AlertSummary(
        String id,
        String title,
        String severity,
        String accountNumber,
        BigDecimal riskScore,
        String createdAt
    ) {}

    public record SystemHealth(
        String database,
        String kafka,
        String redis,
        String graphStore
    ) {}
}
