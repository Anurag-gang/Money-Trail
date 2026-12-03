package com.moneytrail.core.repository;

import com.moneytrail.core.domain.SimulationScenario;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SimulationScenarioRepository extends JpaRepository<SimulationScenario, UUID> {
    Optional<SimulationScenario> findByNameAndIsSyntheticTrue(String name);
}
