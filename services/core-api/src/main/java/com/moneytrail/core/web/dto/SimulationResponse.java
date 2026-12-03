package com.moneytrail.core.web.dto;

import com.moneytrail.core.domain.SimulationScenario;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.UUID;

public record SimulationResponse(
    UUID simulationId,
    String status,
    String scenario,
    long seed,
    int accountCount,
    int txCount,
    int generatedCount,
    int suspiciousPct,
    double speed,
    OffsetDateTime startedAt,
    OffsetDateTime completedAt
) {
    public static SimulationResponse from(SimulationScenario scenario, int generatedCount) {
        double speed = scenario.getTxPerSecond() == null
            ? 0.0
            : scenario.getTxPerSecond().doubleValue();
        int suspiciousPct = scenario.getSuspiciousRatio() == null
            ? 0
            : scenario.getSuspiciousRatio()
                .multiply(java.math.BigDecimal.valueOf(100))
                .setScale(0, java.math.RoundingMode.HALF_UP)
                .intValue();
        return new SimulationResponse(
            scenario.getId(),
            scenario.getStatus(),
            scenario.getScenarioType(),
            scenario.getSeed(),
            scenario.getTargetAccountCount(),
            scenario.getTargetTransactionCount(),
            generatedCount,
            suspiciousPct,
            speed,
            scenario.getStartedAt() == null
                ? null
                : scenario.getStartedAt().atOffset(ZoneOffset.UTC),
            scenario.getCompletedAt() == null
                ? null
                : scenario.getCompletedAt().atOffset(ZoneOffset.UTC)
        );
    }
}
