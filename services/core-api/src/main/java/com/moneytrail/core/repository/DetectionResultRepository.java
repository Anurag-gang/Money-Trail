package com.moneytrail.core.repository;

import com.moneytrail.core.domain.DetectionResult;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DetectionResultRepository extends JpaRepository<DetectionResult, UUID> {
    long countByIsSyntheticTrue();

    long countBySeverity(String severity);

    @Override
    @EntityGraph(attributePaths = {"account", "transaction", "modelVersion"})
    Page<DetectionResult> findAll(Pageable pageable);

    @EntityGraph(attributePaths = {"account", "transaction", "modelVersion"})
    Page<DetectionResult> findBySeverityIgnoreCase(String severity, Pageable pageable);
}
