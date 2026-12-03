package com.moneytrail.core.web.dto;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

public record DetectionTrainResponse(
    UUID modelVersionId,
    String versionTag,
    String modelType,
    boolean active,
    Instant trainedAt,
    Map<String, Object> metrics,
    Map<String, Object> splitMetadata
) {}
