package com.moneytrail.core.service;

import com.moneytrail.core.web.dto.DashboardMetricsResponse;
import com.moneytrail.core.web.dto.HealthResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class DashboardService {

    private static final BigDecimal ZERO = new BigDecimal("0.00");

    private final JdbcTemplate jdbcTemplate;
    private final HealthService healthService;

    public DashboardService(JdbcTemplate jdbcTemplate, HealthService healthService) {
        this.jdbcTemplate = jdbcTemplate;
        this.healthService = healthService;
    }

    public DashboardMetricsResponse summary(String window, Instant from, Instant to) {
        Instant resolvedTo = to == null ? Instant.now() : to;
        Instant resolvedFrom = from == null
            ? resolvedTo.minus(windowHours(window), ChronoUnit.HOURS)
            : from;

        long totalTransactions = countSyntheticTransactions(resolvedFrom, resolvedTo);
        long flaggedTransactions = countFlaggedTransactions(resolvedFrom, resolvedTo);
        long highRiskAccounts = queryLong(
            "select count(*) from accounts where is_synthetic = true and risk_tier in ('HIGH', 'CRITICAL')"
        );
        long activeInvestigations = queryLong(
            "select count(*) from investigations where is_synthetic = true and status <> 'CLOSED'"
        );
        BigDecimal totalVolume = queryDecimal(
            "select coalesce(sum(amount), 0) from transactions "
                + "where is_synthetic = true and tx_timestamp between ? and ?",
            Timestamp.from(resolvedFrom),
            Timestamp.from(resolvedTo)
        );
        BigDecimal averageRiskScore = queryDecimal(
            "select coalesce(avg(risk_score), 0) from transactions "
                + "where is_synthetic = true and tx_timestamp between ? and ?",
            Timestamp.from(resolvedFrom),
            Timestamp.from(resolvedTo)
        );

        long windowSeconds = Math.max(1L, ChronoUnit.SECONDS.between(resolvedFrom, resolvedTo));
        double transactionVelocity = BigDecimal.valueOf(totalTransactions)
            .divide(BigDecimal.valueOf(windowSeconds), 4, RoundingMode.HALF_UP)
            .doubleValue();

        return new DashboardMetricsResponse(
            totalTransactions,
            flaggedTransactions,
            highRiskAccounts,
            activeInvestigations,
            totalVolume == null ? ZERO : totalVolume,
            averageRiskScore == null ? ZERO : averageRiskScore,
            detectionDistribution(resolvedFrom, resolvedTo),
            transactionVelocity,
            recentAlerts(),
            systemHealth()
        );
    }

    private long countSyntheticTransactions(Instant from, Instant to) {
        Long value = jdbcTemplate.queryForObject(
            "select count(*) from transactions where is_synthetic = true and tx_timestamp between ? and ?",
            Long.class,
            Timestamp.from(from),
            Timestamp.from(to)
        );
        return value == null ? 0L : value;
    }

    private long countFlaggedTransactions(Instant from, Instant to) {
        Long value = jdbcTemplate.queryForObject(
            "select count(*) from transactions where is_synthetic = true and is_flagged = true "
                + "and tx_timestamp between ? and ?",
            Long.class,
            Timestamp.from(from),
            Timestamp.from(to)
        );
        return value == null ? 0L : value;
    }

    private Map<String, Long> detectionDistribution(Instant from, Instant to) {
        Map<String, Long> distribution = new LinkedHashMap<>();
        distribution.put("LOW", 0L);
        distribution.put("MEDIUM", 0L);
        distribution.put("HIGH", 0L);
        jdbcTemplate.query(
            "select case "
                + "when risk_score >= 80 then 'HIGH' "
                + "when risk_score >= 50 then 'MEDIUM' "
                + "else 'LOW' end as band, count(*) as total "
                + "from transactions where is_synthetic = true and tx_timestamp between ? and ? "
                + "group by band",
            rs -> {
                distribution.put(rs.getString("band"), rs.getLong("total"));
            },
            Timestamp.from(from),
            Timestamp.from(to)
        );
        return distribution;
    }

    private List<DashboardMetricsResponse.AlertSummary> recentAlerts() {
        List<DashboardMetricsResponse.AlertSummary> alerts = new ArrayList<>();
        jdbcTemplate.query(
            "select fa.id, fa.title, fa.severity, a.account_number, fa.risk_score, fa.created_at "
                + "from fraud_alerts fa join accounts a on a.id = fa.account_id "
                + "order by fa.created_at desc limit 5",
            rs -> {
                Instant createdAt = rs.getTimestamp("created_at") == null
                    ? null
                    : rs.getTimestamp("created_at").toInstant();
                alerts.add(new DashboardMetricsResponse.AlertSummary(
                    String.valueOf(rs.getObject("id")),
                    rs.getString("title"),
                    rs.getString("severity"),
                    rs.getString("account_number"),
                    rs.getBigDecimal("risk_score"),
                    createdAt == null ? null : createdAt.toString()
                ));
            }
        );
        return alerts;
    }

    private DashboardMetricsResponse.SystemHealth systemHealth() {
        HealthResponse health = healthService.checkHealth();
        Map<String, Map<String, Object>> dependencies = health.dependencies();
        return new DashboardMetricsResponse.SystemHealth(
            dependencyStatus(dependencies, "postgres"),
            dependencyStatus(dependencies, "kafka"),
            dependencyStatus(dependencies, "redis"),
            "UP"
        );
    }

    private static String dependencyStatus(
        Map<String, Map<String, Object>> dependencies,
        String name
    ) {
        if (dependencies == null) {
            return "UNKNOWN";
        }
        Map<String, Object> dependency = dependencies.get(name);
        if (dependency == null || dependency.get("status") == null) {
            return "UNKNOWN";
        }
        return String.valueOf(dependency.get("status"));
    }

    private long queryLong(String sql) {
        Long value = jdbcTemplate.queryForObject(sql, Long.class);
        return value == null ? 0L : value;
    }

    private BigDecimal queryDecimal(String sql, Object... args) {
        BigDecimal value = jdbcTemplate.queryForObject(sql, BigDecimal.class, args);
        return value == null ? ZERO : value;
    }

    private static long windowHours(String window) {
        if (window == null || window.isBlank()) {
            return 24L;
        }
        String normalized = window.trim().toLowerCase(Locale.ROOT);
        if (normalized.endsWith("h")) {
            return parsePositive(normalized.substring(0, normalized.length() - 1), 24L);
        }
        if (normalized.endsWith("d")) {
            return parsePositive(normalized.substring(0, normalized.length() - 1), 1L) * 24L;
        }
        if (normalized.endsWith("m")) {
            return Math.max(1L, parsePositive(normalized.substring(0, normalized.length() - 1), 60L) / 60L);
        }
        return parsePositive(normalized, 24L);
    }

    private static long parsePositive(String raw, long fallback) {
        try {
            long value = Long.parseLong(raw.trim());
            return value > 0 ? value : fallback;
        } catch (NumberFormatException ex) {
            return fallback;
        }
    }
}
