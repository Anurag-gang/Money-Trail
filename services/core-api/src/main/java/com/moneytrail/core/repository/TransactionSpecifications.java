package com.moneytrail.core.repository;

import com.moneytrail.core.domain.Account;
import com.moneytrail.core.domain.Transaction;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.Predicate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.domain.Specification;

/**
 * Composable JPA specifications backing the transaction intelligence table. Using
 * specifications keeps nullable filter parameters out of JPQL, which avoids
 * PostgreSQL parameter-type inference problems on {@code :param is null}.
 */
public final class TransactionSpecifications {

    private TransactionSpecifications() {
    }

    public static Specification<Transaction> matching(TransactionFilter filter) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            if (filter.search() != null && !filter.search().isBlank()) {
                String pattern = "%" + filter.search().trim().toLowerCase() + "%";
                Join<Transaction, Account> sender = root.join("senderAccount");
                Join<Transaction, Account> receiver = root.join("receiverAccount");
                predicates.add(cb.or(
                    cb.like(cb.lower(root.get("idempotencyKey")), pattern),
                    cb.like(cb.lower(cb.coalesce(root.get("description"), "")), pattern),
                    cb.like(cb.lower(sender.get("accountNumber")), pattern),
                    cb.like(cb.lower(receiver.get("accountNumber")), pattern)
                ));
            }
            if (filter.status() != null && !filter.status().isBlank()) {
                predicates.add(cb.equal(root.get("status"), filter.status().trim().toUpperCase()));
            }
            if (filter.txType() != null && !filter.txType().isBlank()) {
                predicates.add(cb.equal(root.get("txType"), filter.txType().trim().toUpperCase()));
            }
            if (filter.channel() != null && !filter.channel().isBlank()) {
                predicates.add(cb.equal(root.get("channel"), filter.channel().trim().toUpperCase()));
            }
            if (filter.flagged() != null) {
                predicates.add(cb.equal(root.get("isFlagged"), filter.flagged()));
            }
            if (filter.synthetic() != null) {
                predicates.add(cb.equal(root.get("isSynthetic"), filter.synthetic()));
            }
            if (filter.scenarioId() != null && !filter.scenarioId().isBlank()) {
                try {
                    predicates.add(cb.equal(
                        root.get("scenario").get("id"),
                        UUID.fromString(filter.scenarioId().trim())
                    ));
                } catch (IllegalArgumentException ex) {
                    predicates.add(cb.disjunction());
                }
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };
    }
}
