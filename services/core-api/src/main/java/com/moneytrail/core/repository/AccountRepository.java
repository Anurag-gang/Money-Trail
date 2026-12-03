package com.moneytrail.core.repository;

import com.moneytrail.core.domain.Account;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface AccountRepository extends JpaRepository<Account, UUID> {
    Optional<Account> findByAccountNumber(String accountNumber);

    long countByIsSyntheticTrue();

    long countByIsSyntheticTrueAndRiskTierIn(Collection<String> tiers);

    List<Account> findByIsSyntheticTrueOrderByAccountNumberAsc();

    @Query("select a.riskTier, count(a) from Account a where a.isSynthetic = true group by a.riskTier")
    List<Object[]> countSyntheticByRiskTier();
}
