package com.moneytrail.core.web.dto;

public record SimulationRequest(
    Integer accountCount,
    Integer txCount,
    Integer suspiciousPct,
    String scenario,
    Long seed,
    Integer speed
) {}
