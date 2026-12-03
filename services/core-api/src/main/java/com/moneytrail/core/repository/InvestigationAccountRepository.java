package com.moneytrail.core.repository;

import com.moneytrail.core.domain.InvestigationAccount;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InvestigationAccountRepository extends JpaRepository<InvestigationAccount, UUID> {
    boolean existsByInvestigationIdAndAccountId(UUID investigationId, UUID accountId);

    @EntityGraph(attributePaths = {"account"})
    List<InvestigationAccount> findByInvestigationIdOrderByCreatedAtDesc(UUID investigationId);
}
