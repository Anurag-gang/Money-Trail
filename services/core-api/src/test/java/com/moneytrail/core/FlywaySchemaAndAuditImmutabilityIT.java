package com.moneytrail.core;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

@SpringBootTest
@ActiveProfiles("test")
class FlywaySchemaAndAuditImmutabilityIT {

    private static final Set<String> EXPECTED_16_TABLES = Set.of(
        "roles",
        "users",
        "customers",
        "accounts",
        "simulation_scenarios",
        "transactions",
        "detection_rules",
        "model_versions",
        "detection_results",
        "fraud_alerts",
        "investigations",
        "investigation_accounts",
        "investigation_transactions",
        "investigation_notes",
        "investigation_events",
        "audit_logs"
    );

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void allSixteenTablesAndSeededReferenceDataExist() {
        List<String> tables = jdbcTemplate.queryForList(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'flyway_schema_history'",
            String.class
        );
        assertThat(tables).containsAll(EXPECTED_16_TABLES);
        assertThat(tables).hasSize(16);

        List<String> roles = jdbcTemplate.queryForList("SELECT name FROM roles", String.class);
        assertThat(roles).containsExactlyInAnyOrder("ADMIN", "INVESTIGATOR", "ANALYST");

        Integer ruleCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM detection_rules", Integer.class);
        assertThat(ruleCount).isEqualTo(10);

        Integer baselineCount = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM model_versions WHERE version_tag = 'v1.0.0-rules' AND is_active = true",
            Integer.class
        );
        assertThat(baselineCount).isEqualTo(1);
    }

    @Test
    void transactionIndexesAndPositiveAmountConstraintEnforced() {
        List<String> txIndexes = jdbcTemplate.queryForList(
            "SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'transactions'",
            String.class
        );
        assertThat(txIndexes).contains(
            "idx_transactions_tx_timestamp",
            "idx_transactions_sender_ts",
            "idx_transactions_receiver_ts"
        );

        UUID senderId = jdbcTemplate.queryForObject(
            "SELECT id FROM accounts WHERE account_number = 'SYNTH-ACC-001'",
            UUID.class
        );
        UUID receiverId = jdbcTemplate.queryForObject(
            "SELECT id FROM accounts WHERE account_number = 'SYNTH-ACC-002'",
            UUID.class
        );

        assertThatThrownBy(() -> jdbcTemplate.update(
            "INSERT INTO transactions (idempotency_key, sender_account_id, receiver_account_id, amount, currency, tx_timestamp) VALUES (?, ?, ?, ?, ?, ?)",
            "invalid-amount-test-" + UUID.randomUUID(),
            senderId,
            receiverId,
            BigDecimal.ZERO,
            "USD",
            java.sql.Timestamp.from(Instant.now())
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void selfTransferIsRejectedByDatabaseCheckConstraint() {
        UUID accountId = jdbcTemplate.queryForObject(
            "SELECT id FROM accounts WHERE account_number = 'SYNTH-ACC-001'",
            UUID.class
        );

        assertThatThrownBy(() -> jdbcTemplate.update(
            "INSERT INTO transactions (idempotency_key, sender_account_id, receiver_account_id, amount, currency, tx_timestamp) VALUES (?, ?, ?, ?, ?, ?)",
            "self-transfer-test-" + UUID.randomUUID(),
            accountId,
            accountId,
            new BigDecimal("10.0000"),
            "USD",
            java.sql.Timestamp.from(Instant.now())
        ))
            .isInstanceOf(DataIntegrityViolationException.class)
            .hasMessageContaining("chk_transactions_distinct_accounts");
    }

    @Test
    void distinctAccountTransferIsAcceptedAndConstraintIsRegistered() {
        Integer constraintCount = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM pg_constraint WHERE conname = 'chk_transactions_distinct_accounts' AND contype = 'c'",
            Integer.class
        );
        assertThat(constraintCount).isEqualTo(1);

        Integer appliedMigrations = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM flyway_schema_history WHERE version = '2' AND success = true",
            Integer.class
        );
        assertThat(appliedMigrations).isEqualTo(1);

        UUID senderId = jdbcTemplate.queryForObject(
            "SELECT id FROM accounts WHERE account_number = 'SYNTH-ACC-001'",
            UUID.class
        );
        UUID receiverId = jdbcTemplate.queryForObject(
            "SELECT id FROM accounts WHERE account_number = 'SYNTH-ACC-002'",
            UUID.class
        );
        String idempotencyKey = "distinct-transfer-test-" + UUID.randomUUID();

        int inserted = jdbcTemplate.update(
            "INSERT INTO transactions (idempotency_key, sender_account_id, receiver_account_id, amount, currency, tx_timestamp) VALUES (?, ?, ?, ?, ?, ?)",
            idempotencyKey,
            senderId,
            receiverId,
            new BigDecimal("42.5000"),
            "USD",
            java.sql.Timestamp.from(Instant.now())
        );
        assertThat(inserted).isEqualTo(1);

        Integer stored = jdbcTemplate.queryForObject(
            "SELECT COUNT(*) FROM transactions WHERE idempotency_key = ?",
            Integer.class,
            idempotencyKey
        );
        assertThat(stored).isEqualTo(1);

        jdbcTemplate.update("DELETE FROM transactions WHERE idempotency_key = ?", idempotencyKey);
    }

    @Test
    void auditLogsBlocksUpdateAndDeleteWithSqlState42501() {
        Long id = jdbcTemplate.queryForObject(
            "INSERT INTO audit_logs (action, resource_type, resource_id, outcome) VALUES ('IT_PROBE', 'AUDIT', 'probe-1', 'SUCCESS') RETURNING id",
            Long.class
        );
        assertThat(id).isNotNull();

        assertThatThrownBy(() -> jdbcTemplate.update("UPDATE audit_logs SET action = 'TAMPERED' WHERE id = ?", id))
            .satisfies(ex -> assertThat(extractSqlState(ex)).isEqualTo("42501"));

        assertThatThrownBy(() -> jdbcTemplate.update("DELETE FROM audit_logs WHERE id = ?", id))
            .satisfies(ex -> assertThat(extractSqlState(ex)).isEqualTo("42501"));
    }

    private String extractSqlState(Throwable ex) {
        Throwable cursor = ex;
        while (cursor != null) {
            if (cursor instanceof SQLException sqlEx) {
                return sqlEx.getSQLState();
            }
            cursor = cursor.getCause();
        }
        return null;
    }
}
