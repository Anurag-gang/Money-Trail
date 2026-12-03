package com.moneytrail.core.web.dto;

import com.moneytrail.core.domain.AuditLog;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

public record AuditLogResponse(
    Long id,
    UUID actorUserId,
    String actorUsername,
    String actorRole,
    String action,
    String resourceType,
    String resourceId,
    String outcome,
    String ipAddress,
    Map<String, Object> details,
    Instant createdAt
) {
    public static AuditLogResponse from(AuditLog log) {
        return new AuditLogResponse(
            log.getId(),
            log.getActorUserId(),
            log.getActorUsername(),
            log.getActorRole(),
            log.getAction(),
            log.getResourceType(),
            log.getResourceId(),
            log.getOutcome(),
            log.getIpAddress(),
            log.getDetails(),
            log.getCreatedAt()
        );
    }
}
