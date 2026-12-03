package com.moneytrail.core.repository;

import com.moneytrail.core.domain.InvestigationNote;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InvestigationNoteRepository extends JpaRepository<InvestigationNote, UUID> {
    List<InvestigationNote> findByInvestigationIdOrderByCreatedAtDesc(UUID investigationId);
}
