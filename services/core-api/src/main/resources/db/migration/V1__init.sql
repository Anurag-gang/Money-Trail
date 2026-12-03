-- MONEY TRAIL Core Schema (Flyway V1)
-- System of Record: PostgreSQL 16 (16 tables)

-- 1. roles
CREATE TABLE roles (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name         VARCHAR(50)  NOT NULL UNIQUE CHECK (name IN ('ADMIN', 'INVESTIGATOR', 'ANALYST')),
    display_name VARCHAR(100) NOT NULL,
    description  TEXT,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 2. users
CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username      VARCHAR(64)  NOT NULL UNIQUE,
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    full_name     VARCHAR(150),
    role_id       UUID         NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    is_synthetic  BOOLEAN      NOT NULL DEFAULT FALSE,
    last_login_at TIMESTAMPTZ,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_users_role_id ON users (role_id);

-- 3. customers
CREATE TABLE customers (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    external_ref  VARCHAR(128) UNIQUE,
    full_name     VARCHAR(200) NOT NULL,
    customer_type VARCHAR(32)  NOT NULL DEFAULT 'INDIVIDUAL'
        CHECK (customer_type IN ('INDIVIDUAL', 'BUSINESS', 'MERCHANT', 'SYNTHETIC')),
    email         VARCHAR(255),
    country_code  VARCHAR(2),
    kyc_status    VARCHAR(32)  NOT NULL DEFAULT 'VERIFIED'
        CHECK (kyc_status IN ('PENDING', 'VERIFIED', 'ENHANCED_DUE_DILIGENCE', 'RESTRICTED')),
    risk_tier     VARCHAR(16)  NOT NULL DEFAULT 'LOW'
        CHECK (risk_tier IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    is_synthetic  BOOLEAN      NOT NULL DEFAULT FALSE,
    metadata      JSONB        NOT NULL DEFAULT '{}'::jsonb,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_customers_risk_tier ON customers (risk_tier);
CREATE INDEX idx_customers_is_synthetic ON customers (is_synthetic);

-- 4. accounts
CREATE TABLE accounts (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id      UUID           NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    account_number   VARCHAR(64)    NOT NULL UNIQUE,
    account_type     VARCHAR(32)    NOT NULL DEFAULT 'CHECKING'
        CHECK (account_type IN ('CHECKING', 'SAVINGS', 'BUSINESS', 'WALLET', 'MERCHANT', 'INTERMEDIARY')),
    currency         VARCHAR(3)     NOT NULL DEFAULT 'USD' CHECK (char_length(currency) = 3),
    balance          NUMERIC(19, 4) NOT NULL DEFAULT 0.0000,
    status           VARCHAR(24)    NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'DORMANT', 'FROZEN', 'CLOSED')),
    risk_score       NUMERIC(5, 2)  NOT NULL DEFAULT 0.00 CHECK (risk_score >= 0 AND risk_score <= 100),
    risk_tier        VARCHAR(16)    NOT NULL DEFAULT 'LOW'
        CHECK (risk_tier IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    is_synthetic     BOOLEAN        NOT NULL DEFAULT FALSE,
    last_activity_at TIMESTAMPTZ,
    metadata         JSONB          NOT NULL DEFAULT '{}'::jsonb,
    created_at       TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_accounts_customer_id ON accounts (customer_id);
CREATE INDEX idx_accounts_risk_score ON accounts (risk_score DESC);
CREATE INDEX idx_accounts_status ON accounts (status);
CREATE INDEX idx_accounts_is_synthetic ON accounts (is_synthetic);

-- 5. simulation_scenarios (created prior to transactions for FK)
CREATE TABLE simulation_scenarios (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                     VARCHAR(150)  NOT NULL,
    scenario_type            VARCHAR(48)   NOT NULL
        CHECK (scenario_type IN (
            'NORMAL', 'MONEY_MULE_NETWORK', 'CIRCULAR_NETWORK',
            'RAPID_LAYERING', 'STRUCTURING_LIKE', 'COORDINATED_CLUSTER', 'ACCOUNT_TAKEOVER'
        )),
    status                   VARCHAR(24)   NOT NULL DEFAULT 'IDLE'
        CHECK (status IN ('IDLE', 'RUNNING', 'PAUSED', 'STOPPED', 'COMPLETED')),
    seed                     BIGINT        NOT NULL DEFAULT 42,
    target_account_count     INTEGER       NOT NULL DEFAULT 50 CHECK (target_account_count > 0),
    target_transaction_count INTEGER       NOT NULL DEFAULT 500 CHECK (target_transaction_count > 0),
    generated_count          INTEGER       NOT NULL DEFAULT 0 CHECK (generated_count >= 0),
    suspicious_ratio         NUMERIC(5, 4) NOT NULL DEFAULT 0.1500 CHECK (suspicious_ratio >= 0 AND suspicious_ratio <= 1),
    tx_per_second            NUMERIC(8, 2) NOT NULL DEFAULT 10.00 CHECK (tx_per_second > 0),
    config                   JSONB         NOT NULL DEFAULT '{}'::jsonb,
    is_synthetic             BOOLEAN       NOT NULL DEFAULT TRUE,
    created_by               UUID          REFERENCES users(id) ON DELETE SET NULL,
    started_at               TIMESTAMPTZ,
    completed_at             TIMESTAMPTZ,
    created_at               TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at               TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_simulation_scenarios_status ON simulation_scenarios (status);
CREATE INDEX idx_simulation_scenarios_created_at ON simulation_scenarios (created_at DESC);

-- 6. transactions
CREATE TABLE transactions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key     VARCHAR(128)   NOT NULL UNIQUE,
    sender_account_id   UUID           NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    receiver_account_id UUID           NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    amount              NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
    currency            VARCHAR(3)     NOT NULL DEFAULT 'USD' CHECK (char_length(currency) = 3),
    tx_type             VARCHAR(32)    NOT NULL DEFAULT 'TRANSFER'
        CHECK (tx_type IN ('TRANSFER', 'WIRE', 'ACH', 'CASH_OUT', 'CASH_IN', 'PAYMENT', 'DEBIT')),
    channel             VARCHAR(32)    NOT NULL DEFAULT 'API'
        CHECK (channel IN ('API', 'WEB', 'MOBILE', 'WIRE', 'CSV_IMPORT', 'SIMULATION', 'DATASET_IMPORT')),
    status              VARCHAR(24)    NOT NULL DEFAULT 'COMPLETED'
        CHECK (status IN ('PENDING', 'COMPLETED', 'FLAGGED', 'BLOCKED', 'FAILED')),
    tx_timestamp        TIMESTAMPTZ    NOT NULL,
    risk_score          NUMERIC(5, 2)  NOT NULL DEFAULT 0.00 CHECK (risk_score >= 0 AND risk_score <= 100),
    is_flagged          BOOLEAN        NOT NULL DEFAULT FALSE,
    is_synthetic        BOOLEAN        NOT NULL DEFAULT FALSE,
    dataset_source      VARCHAR(64),
    scenario_id         UUID           REFERENCES simulation_scenarios(id) ON DELETE SET NULL,
    description         VARCHAR(500),
    metadata            JSONB          NOT NULL DEFAULT '{}'::jsonb,
    created_at          TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_transactions_tx_timestamp ON transactions (tx_timestamp DESC);
CREATE INDEX idx_transactions_sender_ts ON transactions (sender_account_id, tx_timestamp DESC);
CREATE INDEX idx_transactions_receiver_ts ON transactions (receiver_account_id, tx_timestamp DESC);
CREATE INDEX idx_transactions_scenario_id ON transactions (scenario_id);
CREATE INDEX idx_transactions_is_flagged ON transactions (is_flagged);
CREATE INDEX idx_transactions_is_synthetic ON transactions (is_synthetic);
CREATE INDEX idx_transactions_risk_score ON transactions (risk_score DESC);

-- 7. detection_rules
CREATE TABLE detection_rules (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_code        VARCHAR(64)   NOT NULL UNIQUE,
    name             VARCHAR(150)  NOT NULL,
    pattern_category VARCHAR(64)   NOT NULL,
    description      TEXT          NOT NULL,
    severity         VARCHAR(16)   NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    weight           NUMERIC(5, 2) NOT NULL DEFAULT 1.00 CHECK (weight >= 0 AND weight <= 100),
    threshold_config JSONB         NOT NULL DEFAULT '{}'::jsonb,
    is_enabled       BOOLEAN       NOT NULL DEFAULT TRUE,
    version          INTEGER       NOT NULL DEFAULT 1,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_detection_rules_enabled ON detection_rules (is_enabled);
CREATE INDEX idx_detection_rules_pattern ON detection_rules (pattern_category);

-- 8. model_versions
CREATE TABLE model_versions (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version_tag    VARCHAR(64)  NOT NULL UNIQUE,
    model_type     VARCHAR(48)  NOT NULL CHECK (model_type IN ('HYBRID', 'RULE_ENGINE', 'ISOLATION_FOREST', 'XGBOOST')),
    artifact_path  VARCHAR(512),
    is_active      BOOLEAN      NOT NULL DEFAULT FALSE,
    metrics        JSONB        NOT NULL DEFAULT '{}'::jsonb,
    split_metadata JSONB        NOT NULL DEFAULT '{}'::jsonb,
    trained_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_model_versions_active ON model_versions (is_active);

-- 9. detection_results
CREATE TABLE detection_results (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id      UUID          REFERENCES transactions(id) ON DELETE CASCADE,
    account_id          UUID          NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    model_version_id    UUID          REFERENCES model_versions(id) ON DELETE SET NULL,
    risk_score          NUMERIC(5, 2) NOT NULL CHECK (risk_score >= 0 AND risk_score <= 100),
    severity            VARCHAR(16)   NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    rule_score          NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    anomaly_score       NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    ml_probability      NUMERIC(6, 5) NOT NULL DEFAULT 0.00000,
    graph_score         NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    triggered_rules     JSONB         NOT NULL DEFAULT '[]'::jsonb,
    supporting_evidence JSONB         NOT NULL DEFAULT '{}'::jsonb,
    latency_ms          INTEGER       NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
    is_synthetic        BOOLEAN       NOT NULL DEFAULT FALSE,
    detected_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_detection_results_tx ON detection_results (transaction_id);
CREATE INDEX idx_detection_results_account ON detection_results (account_id);
CREATE INDEX idx_detection_results_model ON detection_results (model_version_id);
CREATE INDEX idx_detection_results_detected_at ON detection_results (detected_at DESC);
CREATE INDEX idx_detection_results_severity ON detection_results (severity);

-- 10. fraud_alerts
CREATE TABLE fraud_alerts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    detection_result_id UUID          NOT NULL UNIQUE REFERENCES detection_results(id) ON DELETE CASCADE,
    account_id          UUID          NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    transaction_id      UUID          REFERENCES transactions(id) ON DELETE SET NULL,
    title               VARCHAR(255)  NOT NULL,
    summary             TEXT          NOT NULL,
    severity            VARCHAR(16)   NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    risk_score          NUMERIC(5, 2) NOT NULL CHECK (risk_score >= 0 AND risk_score <= 100),
    status              VARCHAR(24)   NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'IN_INVESTIGATION', 'DISMISSED', 'RESOLVED')),
    is_synthetic        BOOLEAN       NOT NULL DEFAULT FALSE,
    acknowledged_by     UUID          REFERENCES users(id) ON DELETE SET NULL,
    acknowledged_at     TIMESTAMPTZ,
    created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_fraud_alerts_account ON fraud_alerts (account_id);
CREATE INDEX idx_fraud_alerts_status ON fraud_alerts (status);
CREATE INDEX idx_fraud_alerts_severity ON fraud_alerts (severity);
CREATE INDEX idx_fraud_alerts_created_at ON fraud_alerts (created_at DESC);

-- 11. investigations
CREATE TABLE investigations (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_number  VARCHAR(64)  NOT NULL UNIQUE,
    title        VARCHAR(255) NOT NULL,
    description  TEXT,
    status       VARCHAR(24)  NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'ESCALATED', 'RESOLVED', 'CLOSED')),
    priority     VARCHAR(16)  NOT NULL DEFAULT 'MEDIUM'
        CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    assigned_to  UUID         REFERENCES users(id) ON DELETE SET NULL,
    created_by   UUID         REFERENCES users(id) ON DELETE SET NULL,
    findings     TEXT,
    is_synthetic BOOLEAN      NOT NULL DEFAULT FALSE,
    closed_at    TIMESTAMPTZ,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_investigations_status ON investigations (status);
CREATE INDEX idx_investigations_assigned_to ON investigations (assigned_to);
CREATE INDEX idx_investigations_created_at ON investigations (created_at DESC);

-- 12. investigation_accounts
CREATE TABLE investigation_accounts (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    investigation_id UUID        NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
    account_id       UUID        NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    role_in_case     VARCHAR(48) NOT NULL DEFAULT 'SUBJECT',
    added_by         UUID        REFERENCES users(id) ON DELETE SET NULL,
    notes            TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (investigation_id, account_id)
);
CREATE INDEX idx_inv_accounts_account ON investigation_accounts (account_id);

-- 13. investigation_transactions
CREATE TABLE investigation_transactions (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    investigation_id UUID        NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
    transaction_id   UUID        NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    added_by         UUID        REFERENCES users(id) ON DELETE SET NULL,
    evidence_tag     VARCHAR(64),
    notes            TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (investigation_id, transaction_id)
);
CREATE INDEX idx_inv_transactions_tx ON investigation_transactions (transaction_id);

-- 14. investigation_notes
CREATE TABLE investigation_notes (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    investigation_id UUID        NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
    author_id        UUID        REFERENCES users(id) ON DELETE SET NULL,
    content          TEXT        NOT NULL,
    note_type        VARCHAR(32) NOT NULL DEFAULT 'ANALYST_NOTE'
        CHECK (note_type IN ('ANALYST_NOTE', 'FINDING', 'AI_SUGGESTION', 'EVIDENCE_SUMMARY', 'STATUS_RATIONALE')),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_inv_notes_investigation ON investigation_notes (investigation_id, created_at DESC);

-- 15. investigation_events
CREATE TABLE investigation_events (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    investigation_id UUID        NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
    actor_id         UUID        REFERENCES users(id) ON DELETE SET NULL,
    event_type       VARCHAR(64) NOT NULL,
    payload          JSONB       NOT NULL DEFAULT '{}'::jsonb,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_inv_events_investigation ON investigation_events (investigation_id, created_at DESC);

-- 16. audit_logs (append-only + DB-level immutability triggers)
CREATE TABLE audit_logs (
    id             BIGSERIAL PRIMARY KEY,
    actor_user_id  UUID         REFERENCES users(id) ON DELETE SET NULL,
    actor_username VARCHAR(64),
    actor_role     VARCHAR(50),
    action         VARCHAR(64)  NOT NULL,
    resource_type  VARCHAR(64)  NOT NULL,
    resource_id    VARCHAR(128),
    outcome        VARCHAR(24)  NOT NULL DEFAULT 'SUCCESS' CHECK (outcome IN ('SUCCESS', 'FAILURE', 'DENIED')),
    ip_address     VARCHAR(64),
    user_agent     VARCHAR(512),
    details        JSONB        NOT NULL DEFAULT '{}'::jsonb,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_audit_logs_actor ON audit_logs (actor_user_id);
CREATE INDEX idx_audit_logs_action ON audit_logs (action);
CREATE INDEX idx_audit_logs_created_at ON audit_logs (created_at DESC);
CREATE INDEX idx_audit_logs_resource ON audit_logs (resource_type, resource_id);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only: % operations are prohibited', TG_OP
        USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_no_update_delete
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_log_mutation();

CREATE TRIGGER trg_audit_logs_no_truncate
    BEFORE TRUNCATE ON audit_logs
    FOR EACH STATEMENT
    EXECUTE FUNCTION prevent_audit_log_mutation();

-- =============================================================================
-- Reference Seed Data (Structural: 3 Roles, 10 Detection Rules, 1 Model Version)
-- =============================================================================

INSERT INTO roles (id, name, display_name, description) VALUES
    ('11111111-1111-1111-1111-111111111101', 'ADMIN', 'Administrator', 'Full platform administration, rule configuration, model training, and complete audit log access'),
    ('11111111-1111-1111-1111-111111111102', 'INVESTIGATOR', 'Financial Investigator', 'Transaction ingestion, simulation control, full case lifecycle management, and case-scoped audit access'),
    ('11111111-1111-1111-1111-111111111103', 'ANALYST', 'Analyst', 'Read access to monitoring dashboards, transactions, network intelligence, trace execution, and reports')
ON CONFLICT (name) DO NOTHING;

INSERT INTO detection_rules (rule_code, name, pattern_category, description, severity, weight, threshold_config, is_enabled, version) VALUES
    ('RULE_UNUSUAL_VELOCITY', 'Unusual Transaction Velocity', 'unusual_velocity', 'Flags accounts exhibiting abnormally high transaction frequency within a short rolling window.', 'HIGH', 14.00, '{"max_tx_per_window": 8, "window_minutes": 15}'::jsonb, TRUE, 1),
    ('RULE_STRUCTURING_PATTERN', 'Structuring-Like Split Transfers', 'structuring_like_patterns', 'Detects repeated transfers clustered just below standard reporting thresholds within a 24-hour window.', 'HIGH', 15.00, '{"reporting_threshold": 10000, "lower_band": 8500, "min_split_count": 3, "window_hours": 24}'::jsonb, TRUE, 1),
    ('RULE_CIRCULAR_TRANSFER', 'Circular Fund Movement', 'circular_transfers', 'Identifies multi-hop transfer cycles returning a significant fraction of funds to an originating account.', 'CRITICAL', 20.00, '{"max_hops": 6, "window_hours": 72, "min_return_ratio": 0.65}'::jsonb, TRUE, 1),
    ('RULE_RAPID_FUND_MOVEMENT', 'Rapid Pass-Through Movement', 'rapid_fund_movement', 'Detects incoming funds forwarded rapidly to downstream accounts with minimal retention.', 'HIGH', 16.00, '{"max_hold_minutes": 20, "min_pass_through_ratio": 0.85}'::jsonb, TRUE, 1),
    ('RULE_SHARED_DESTINATION', 'Shared Destination Aggregation', 'shared_destinations', 'Detects multiple distinct senders funneling transfers into a common destination account.', 'MEDIUM', 11.00, '{"min_distinct_senders": 5, "window_hours": 24}'::jsonb, TRUE, 1),
    ('RULE_UNUSUAL_AMOUNT', 'Unusual Transfer Amount', 'unusual_amounts', 'Flags transaction amounts deviating sharply from historical account norms and high-value thresholds.', 'MEDIUM', 10.00, '{"z_score_threshold": 3.0, "min_absolute_amount": 25000}'::jsonb, TRUE, 1),
    ('RULE_DORMANT_ACTIVATION', 'Dormant Account Activation', 'dormant_activation', 'Flags previously inactive accounts abruptly initiating high-value transfers.', 'HIGH', 13.00, '{"dormant_days": 90, "spike_amount": 10000}'::jsonb, TRUE, 1),
    ('RULE_SUDDEN_BEHAVIOR_CHANGE', 'Sudden Behavior Shift', 'sudden_behavior_change', 'Detects sharp volume or counterparty pattern shifts relative to 30-day account baseline.', 'MEDIUM', 11.00, '{"baseline_days": 30, "volume_multiplier": 4.0}'::jsonb, TRUE, 1),
    ('RULE_SUSPICIOUS_CLUSTER', 'Suspicious Network Cluster', 'suspicious_clusters', 'Identifies densely connected account communities containing multiple elevated-risk entities.', 'CRITICAL', 18.00, '{"min_cluster_density": 0.6, "min_flagged_neighbors": 2}'::jsonb, TRUE, 1),
    ('RULE_UNUSUAL_INTERMEDIARY', 'Unusual Intermediary Activity', 'unusual_intermediary_activity', 'Detects accounts acting predominantly as high-throughput pass-through intermediaries.', 'HIGH', 15.00, '{"min_in_degree": 3, "min_out_degree": 3, "net_retention_max_ratio": 0.15}'::jsonb, TRUE, 1)
ON CONFLICT (rule_code) DO NOTHING;

INSERT INTO model_versions (id, version_tag, model_type, artifact_path, is_active, metrics, split_metadata) VALUES
    ('22222222-2222-2222-2222-222222222201', 'v1.0.0-rules', 'RULE_ENGINE', NULL, TRUE, '{"precision": null, "recall": null, "f1": null, "note": "Baseline deterministic rule engine prior to ML training"}'::jsonb, '{"mode": "rule_baseline"}'::jsonb)
ON CONFLICT (version_tag) DO NOTHING;
