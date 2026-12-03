package com.moneytrail.core.repository;

import com.moneytrail.core.domain.Role;
import com.moneytrail.core.domain.RoleName;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface RoleRepository extends JpaRepository<Role, UUID> {
    Optional<Role> findByName(RoleName name);
}
