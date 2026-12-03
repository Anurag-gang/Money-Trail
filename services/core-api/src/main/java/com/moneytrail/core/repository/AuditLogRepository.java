package com.moneytrail.core.repository;

import com.moneytrail.core.domain.AuditLog;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AuditLogRepository extends JpaRepository<AuditLog, Long> {
    List<AuditLog> findByActorUserIdOrderByCreatedAtDesc(UUID actorUserId);

    List<AuditLog> findByActionOrderByCreatedAtDesc(String action);
}
