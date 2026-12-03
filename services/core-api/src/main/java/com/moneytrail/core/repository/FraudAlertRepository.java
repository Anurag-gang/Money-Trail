package com.moneytrail.core.repository;

import com.moneytrail.core.domain.FraudAlert;
import java.util.Collection;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FraudAlertRepository extends JpaRepository<FraudAlert, UUID> {
    long countByIsSyntheticTrueAndStatusIn(Collection<String> statuses);

    long countByIsSyntheticTrue();
}
