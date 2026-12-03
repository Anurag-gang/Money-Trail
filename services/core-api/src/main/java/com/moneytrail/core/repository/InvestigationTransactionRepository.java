package com.moneytrail.core.repository;

import com.moneytrail.core.domain.InvestigationTransaction;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

public interface InvestigationTransactionRepository extends JpaRepository<InvestigationTransaction, UUID> {
    boolean existsByInvestigationIdAndTransactionId(UUID investigationId, UUID transactionId);

    @EntityGraph(attributePaths = {"transaction", "transaction.senderAccount", "transaction.receiverAccount"})
    List<InvestigationTransaction> findByInvestigationIdOrderByCreatedAtDesc(UUID investigationId);
}
