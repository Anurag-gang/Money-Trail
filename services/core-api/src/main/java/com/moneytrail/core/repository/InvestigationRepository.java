package com.moneytrail.core.repository;

import com.moneytrail.core.domain.Investigation;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InvestigationRepository extends JpaRepository<Investigation, UUID> {
    Optional<Investigation> findByCaseNumber(String caseNumber);

    long countByIsSyntheticTrueAndStatusNot(String status);

    Page<Investigation> findByStatusIgnoreCase(String status, Pageable pageable);
}
