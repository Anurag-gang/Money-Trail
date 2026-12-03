package com.moneytrail.core.web.dto;

import java.time.Instant;
import java.util.List;
import java.util.Map;

public record AssistantResponse(
    String reply,
    String model,
    boolean grounded,
    List<String> referencedEntities,
    Map<String, Object> evidenceContext,
    Instant timestamp
) {}
