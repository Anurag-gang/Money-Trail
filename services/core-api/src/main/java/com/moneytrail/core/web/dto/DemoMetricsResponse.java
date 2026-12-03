package com.moneytrail.core.web.dto;

import java.math.BigDecimal;
import java.util.Map;

public record DemoMetricsResponse(
    boolean isSynthetic,
    String disclaimer,
    long totalAccounts,
    long highRiskAccounts,
    long totalTransactions,
    long flaggedTransactions,
    BigDecimal totalVolume,
    BigDecimal averageRiskScore,
    long openAlerts,
    long activeInvestigations,
    long enabledDetectionRules,
    Map<String, Long> riskDistribution
) {}
