# MONEY TRAIL — API Documentation

All Core API endpoints are served on `http://localhost:8081` (configurable via `CORE_API_PORT`) and return RFC 7807 `application/problem+json` on errors.

## Authentication & RBAC
- `POST /api/v1/auth/register` — Register a new analyst account (public).
- `POST /api/v1/auth/login` — Authenticate and receive JWT `accessToken` (public).
- `POST /api/v1/auth/logout` — Revoke active JWT in Redis blacklist (authenticated).
- `GET /api/v1/auth/me` — Current user profile and role (authenticated).

## Transactions, Simulations & Streaming
- `GET /api/v1/transactions` — Paginated, filterable, sortable transaction ledger.
- `POST /api/v1/transactions` — Ingest a single transaction (triggers real-time detection & SSE).
- `POST /api/v1/transactions/batch` — Batch transaction ingestion.
- `GET /api/v1/transactions/export` — CSV export with CSV-injection neutralization.
- `POST /api/v1/transactions/import` — CSV import.
- `POST /api/v1/transactions/import/dataset?format=PAYSIM|AMLSIM` — Public dataset importer.
- `POST /api/v1/simulations/start` — Start synthetic scenario (`normal`, `money_mule_network`, `circular_network`, `rapid_layering`, `structuring_like`, `coordinated_cluster`, `account_takeover`).
- `POST /api/v1/simulations/{id}/pause|resume|stop` — Lifecycle controls.
- `GET /api/v1/stream/events` — Authenticated SSE stream (`Last-Event-ID` replay supported).

## Network, Trace & Dashboard
- `GET /api/v1/dashboard/summary?window=24h|7d|30d` — Live KPIs, distribution, alerts, health.
- `GET /api/v1/network/graph` & `POST /api/v1/network/rebuild` — Account/transaction graph.
- `POST /api/v1/investigations/trace` — Multi-hop Follow-the-Money traversal.

## Hybrid Detection
- `GET /api/v1/detection/results` — Paginated explainable detection results.
- `GET /api/v1/detection/rules` — List all 10 behavioral detection rules.
- `PUT /api/v1/detection/rules/{id}` — Update rule threshold/weight/enabled (**ADMIN only**).
- `GET /api/v1/detection/metrics` — Model evaluation metrics & anti-leakage `splitMetadata`.
- `POST /api/v1/detection/train` — Train hybrid Isolation Forest + XGBoost model (**ADMIN only**).

## Cases, Assistant, Reports & Audit
- `GET /api/v1/cases`, `GET /api/v1/cases/{id}` — List and inspect investigation cases.
- `POST /api/v1/cases`, `PATCH /api/v1/cases/{id}/status`, `POST /api/v1/cases/{id}/notes`, `POST /api/v1/cases/{id}/evidence` (**ADMIN, INVESTIGATOR**).
- `POST /api/v1/assistant/chat` — Grounded Ollama investigation assistant.
- `GET /api/v1/reports/export?category=...&format=csv|pdf` — Export across 6 report categories.
- `GET /api/v1/audit-logs` — Immutable audit log (**ADMIN, INVESTIGATOR**; `audit_logs` report export **ADMIN only**).
