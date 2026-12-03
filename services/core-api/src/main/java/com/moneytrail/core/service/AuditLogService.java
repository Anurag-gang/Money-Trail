package com.moneytrail.core.service;

import com.moneytrail.core.domain.AuditLog;
import com.moneytrail.core.repository.AuditLogRepository;
import java.util.Collections;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuditLogService {

    private final AuditLogRepository auditLogRepository;

    public AuditLogService(AuditLogRepository auditLogRepository) {
        this.auditLogRepository = auditLogRepository;
    }

    @Transactional(propagation = Propagation.REQUIRED)
    public AuditLog record(AuditCommand command) {
        return persist(command);
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public AuditLog recordIndependent(AuditCommand command) {
        return persist(command);
    }

    private AuditLog persist(AuditCommand command) {
        AuditLog entry = new AuditLog();
        entry.setActorUserId(command.actorUserId());
        entry.setActorUsername(command.actorUsername());
        entry.setActorRole(command.actorRole());
        entry.setAction(command.action());
        entry.setResourceType(command.resourceType());
        entry.setResourceId(command.resourceId());
        entry.setOutcome(command.outcome() != null ? command.outcome() : "SUCCESS");
        entry.setIpAddress(command.ipAddress());
        entry.setUserAgent(truncate(command.userAgent(), 512));
        entry.setDetails(command.details() != null ? command.details() : Collections.emptyMap());
        return auditLogRepository.save(entry);
    }

    private String truncate(String value, int maxLength) {
        if (value == null || value.length() <= maxLength) {
            return value;
        }
        return value.substring(0, maxLength);
    }

    public record AuditCommand(
        UUID actorUserId,
        String actorUsername,
        String actorRole,
        String action,
        String resourceType,
        String resourceId,
        String outcome,
        String ipAddress,
        String userAgent,
        Map<String, Object> details
    ) {}
}
