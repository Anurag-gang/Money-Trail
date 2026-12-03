# MONEY TRAIL — Database Schema

PostgreSQL 16 schema managed by Flyway (`V1__init.sql`, `V2__transactions_distinct_accounts.sql`), comprising **16 core tables**.

```mermaid
erDiagram
  ROLES ||--o{ USERS : assigns
  CUSTOMERS ||--o{ ACCOUNTS : owns
  ACCOUNTS ||--o{ TRANSACTIONS : sends_receives
  SIMULATION_SCENARIOS ||--o{ TRANSACTIONS : groups
  TRANSACTIONS ||--o{ DETECTION_RESULTS : evaluated_by
  MODEL_VERSIONS ||--o{ DETECTION_RESULTS : produced_by
  DETECTION_RESULTS ||--o| FRAUD_ALERTS : raises
  INVESTIGATIONS ||--o{ INVESTIGATION_ACCOUNTS : links
  INVESTIGATIONS ||--o{ INVESTIGATION_TRANSACTIONS : links
  INVESTIGATIONS ||--o{ INVESTIGATION_NOTES : contains
  INVESTIGATIONS ||--o{ INVESTIGATION_EVENTS : logs
```

## Key Invariants & Constraints
- **Self-Transfer Prevention (`V2`):** `chk_transactions_distinct_accounts CHECK (sender_account_id <> receiver_account_id)` enforces distinct counterparties at the database level.
- **Immutable Audit Logs:** `trg_audit_logs_no_update_delete` and `trg_audit_logs_no_truncate` raise SQLSTATE `42501` on any `UPDATE`, `DELETE`, or `TRUNCATE` on `audit_logs`.
- **5-State Case Lifecycle:** `investigations.status` is constrained to `OPEN`, `UNDER_REVIEW`, `ESCALATED`, `RESOLVED`, `CLOSED`.
- **Synthetic Separation:** `accounts`, `transactions`, `detection_results`, `fraud_alerts`, and `investigations` carry explicit `is_synthetic` flags.
