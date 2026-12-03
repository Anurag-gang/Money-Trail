package com.moneytrail.core.web.dto;

import java.time.Instant;
import java.util.Map;

public record HealthResponse(
    String status,
    String service,
    String version,
    Instant timestamp,
    Map<String, Map<String, Object>> dependencies
) {}
