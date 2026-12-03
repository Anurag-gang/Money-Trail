package com.moneytrail.core.repository;

import com.moneytrail.core.domain.DetectionRule;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DetectionRuleRepository extends JpaRepository<DetectionRule, UUID> {
    Optional<DetectionRule> findByRuleCode(String ruleCode);

    long countByIsEnabledTrue();
}
