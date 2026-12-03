# MONEY TRAIL

> **Every Transaction Leaves a Trail. Follow It.**

MONEY TRAIL is a production-oriented, real-time financial fraud intelligence and investigation platform. It ingests transaction streams, scores behavioral and graph anomalies with a hybrid detection engine, projects entity networks into Neo4j/NetworkX, traces multi-hop fund flows, and equips investigators with an interactive case workspace and a local Ollama-powered AI assistant.

> **Synthetic & Public Research Data Disclaimer:** MONEY TRAIL is designed exclusively for synthetic financial data and appropriately licensed public research datasets (such as PaySim and IBM AMLSim). Risk scores, alerts, and model outputs never establish actual criminal conduct.

## Architecture Overview

```mermaid
flowchart LR
  Web["Next.js Web Terminal (:3001)"] -->|REST + JWT + SSE| Core["Core API - Spring Boot (:8081)"]
  Core --> PG[(PostgreSQL 16 :5433)]
  Core --> Redis[(Redis 7 :6380)]
  Core --> Kafka[Kafka KRaft :9092]
  Core -->|Internal Token| Intel["Intelligence API - FastAPI (:8002)"]
  Intel --> Neo4j[(Neo4j 5 :7474/:7687)]
  Intel --> Ollama["Ollama Local LLM (:11434)"]
  Core --> OTel["OTel Collector (:4317)"]
  Intel --> Prom["Prometheus (:9090)"]
  Core --> Prom
  Prom --> Graf["Grafana (:3002)"]
```

## Key Capabilities

- **Command Center (`/dashboard`):** Live KPIs, transaction detection distribution, recent alerts, system health, and real-time SSE updates.
- **Transaction Intelligence (`/transactions`):** Paginated, searchable, sortable ledger with side drawer, CSV import/export (with CSV-injection neutralization), PaySim/IBM AMLSim importers, and deterministic 7-scenario synthetic simulation generator.
- **Network Intelligence (`/network`):** Interactive graph explorer backed by Neo4j + NetworkX fallback with node expansion, degree/risk attributes, and suspicious cluster highlighting.
- **Follow the Money (`/investigations/trace`):** Multi-hop fund traversal separating **Gross Volume**, **Unique Transaction Sum**, and **Estimated Fund Flow**, plus cycle and intermediary detection.
- **Hybrid Fraud Detection (`/detection`):** 10 active behavioral rule patterns, Isolation Forest anomaly scoring, XGBoost classification with strict chronological + entity-grouped anti-leakage splits, explainable alerts, and admin threshold/retraining controls.
- **Investigation Workspace (`/cases`, `/cases/[id]`):** 5-state case lifecycle (`OPEN` → `UNDER_REVIEW` → `ESCALATED` → `RESOLVED` → `CLOSED`), notes, evidence attachment, and chronological timeline.
- **Local AI Assistant (`/assistant`):** Grounded Ollama integration querying real platform entities without hallucinating IDs.
- **Reporting & Audit (`/reports`):** Reproducible PDF (`%PDF-1.4`) and CSV-injection-safe CSV exports across 6 categories, plus an immutable append-only audit log UI.

## Quick Start (Docker Compose)

1. Copy `.env.example` to `.env` and adjust any credentials if needed.
2. Start the full stack:
   ```powershell
   .\scripts\up.ps1
   ```
   Or on Linux/macOS:
   ```bash
   ./scripts/up.sh
   ```
3. Verify all services:
   ```powershell
   .\scripts\verify-stack.ps1
   ```
4. Open the web terminal at `http://localhost:3001` (Core API at `http://localhost:8081`, Intelligence API at `http://localhost:8002`).

See [MANUAL_SETUP.md](MANUAL_SETUP.md) for detailed configuration, seeded demo credentials, and optional dataset downloads, and `docs/` for architecture, API, schema, ML methodology, security, and deployment guides.
