package com.moneytrail.core.repository;

import com.moneytrail.core.domain.ModelVersion;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ModelVersionRepository extends JpaRepository<ModelVersion, UUID> {
    Optional<ModelVersion> findByVersionTag(String versionTag);

    Optional<ModelVersion> findFirstByIsActiveTrueOrderByTrainedAtDesc();
}
