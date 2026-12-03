package com.moneytrail.core.repository;

import com.moneytrail.core.domain.Transaction;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.jpa.domain.Specification;

public interface TransactionRepository extends JpaRepository<Transaction, UUID>, JpaSpecificationExecutor<Transaction> {
    Optional<Transaction> findByIdempotencyKey(String idempotencyKey);

    long countByIsSyntheticTrue();

    long countByIsSyntheticTrueAndIsFlaggedTrue();

    @Query("select coalesce(sum(t.amount), 0) from Transaction t where t.isSynthetic = true")
    BigDecimal sumSyntheticVolume();

    @Query("select coalesce(avg(t.riskScore), 0) from Transaction t where t.isSynthetic = true")
    BigDecimal avgSyntheticRiskScore();

    @Query("""
        select t from Transaction t
        join fetch t.senderAccount
        join fetch t.receiverAccount
        where t.isSynthetic = true
        order by t.txTimestamp asc
        """)
    List<Transaction> findSyntheticWithAccountsOrderByTxTimestampAsc();

    @Query("""
        select t from Transaction t
        join fetch t.senderAccount
        join fetch t.receiverAccount
        order by t.txTimestamp asc
        """)
    List<Transaction> findAllWithAccountsOrderByTxTimestampAsc();

    @Override
    @EntityGraph(attributePaths = {"senderAccount", "receiverAccount", "scenario"})
    Page<Transaction> findAll(Specification<Transaction> spec, Pageable pageable);
}
