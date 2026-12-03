package com.moneytrail.core.repository;

import com.moneytrail.core.domain.Customer;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CustomerRepository extends JpaRepository<Customer, UUID> {
    Optional<Customer> findByExternalRef(String externalRef);
}
