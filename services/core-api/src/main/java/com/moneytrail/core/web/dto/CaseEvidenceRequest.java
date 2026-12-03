package com.moneytrail.core.web.dto;

import java.util.List;
import java.util.Map;
import java.util.UUID;

public record CaseEvidenceRequest(
    List<UUID> accountIds,
    List<String> accountNumbers,
    List<UUID> transactionIds,
    Map<String, Object> graphSnapshot,
    String notes
) {}
