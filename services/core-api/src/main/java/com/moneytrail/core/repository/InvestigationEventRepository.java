package com.moneytrail.core.repository;

import com.moneytrail.core.domain.InvestigationEvent;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InvestigationEventRepository extends JpaRepository<InvestigationEvent, UUID> {
    List<InvestigationEvent> findByInvestigationIdOrderByCreatedAtDesc(UUID investigationId);
}
