# MONEY TRAIL — Manual Setup & Configuration Guide

This document lists **every** manual step required to run, configure, and verify MONEY TRAIL locally without paid APIs or cloud accounts.

---

## 1. Mandatory Steps

### 1.1 Prerequisites
- **Docker Desktop** (or Docker Engine + Compose v2) with at least **8 GiB RAM** allocated to the Docker VM.
- **Node.js 20+** (for local web/E2E tooling if running outside Docker).
- **Windows / WSL2 Memory Configuration (`.wslconfig`):**
  Create or update `C:\Users\<your-user>\.wslconfig` so Docker Desktop can run all 11+ services comfortably without OOMKills:
  ```ini
  [wsl2]
  memory=10GB
  processors=4
  swap=4GB
  ```
  Restart WSL after editing: `wsl --shutdown`.

### 1.2 Environment Configuration
1. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Default non-colliding host ports configured in `.env.example`:
   - Web Frontend: `3001` (`WEB_PORT=3001`)
   - Core API: `8081` (`CORE_API_PORT=8081`)
   - Intelligence API: `8002` (`INTELLIGENCE_API_PORT=8002`)
   - Grafana: `3002` (`GRAFANA_PORT=3002`)
   - PostgreSQL: `5433` (`POSTGRES_PORT=5433`)
   - Redis: `6380` (`REDIS_PORT=6380`)
   - Kafka External: `9092` (`KAFKA_EXTERNAL_PORT=9092`)
   - Neo4j HTTP / Bolt: `7474` / `7687`
   - Ollama: `11434`
   - Prometheus: `9090`
   - SonarQube: `9000`
   - OTel Collector gRPC / HTTP: `4317` / `4318`
3. Replace placeholder secrets (`JWT_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `INTERNAL_SERVICE_TOKEN`, `NEO4J_AUTH`) before any shared or staging deployment.

### 1.3 Seeded Demo Users (Development / Demo Mode)
When `SEED_DEMO_USERS=true` (enabled in `.env.example`), `DemoSeedRunner` creates three role-based demo accounts:
- **Administrator:** `admin` / `MoneyTrail!Admin2026` (full access: rules, ML training, audit logs)
- **Financial Investigator:** `investigator` / `MoneyTrail!Inv2026` (ingestion, simulations, case lifecycle)
- **Analyst:** `analyst` / `MoneyTrail!Analyst2026` (read-only dashboards, network, trace, reports, assistant)

### 1.4 Starting and Verifying the Stack
```powershell
.\scripts\up.ps1
.\scripts\verify-stack.ps1
```

---

## 2. Optional Steps

### 2.1 Public Research Datasets (PaySim & IBM AMLSim)
MONEY TRAIL includes offline-ready fixture samples in `data/fixtures/`.
- **IBM AMLSim:** Automatically downloadable via:
  ```bash
  python scripts/fetch_datasets.py --dataset amlsim
  ```
- **PaySim (Kaggle):** Kaggle requires an authenticated browser download. To use the full PaySim dataset:
  1. Download `PS_20174392719_1491204439457_log.csv` from Kaggle (`ealaxi/paysim1`).
  2. Place it in `data/raw/paysim.csv` and import via `/transactions` or `POST /api/v1/transactions/import/dataset?format=PAYSIM`.

### 2.2 Local Ollama Model Pulling
The `ollama-init` Compose service automatically pulls the configured `OLLAMA_MODEL` (`llama3.2:1b` by default) on first boot. If offline or pulling a larger model:
```bash
docker compose exec ollama ollama pull llama3.2:1b
```

### 2.3 Local SonarQube Analysis
SonarQube Community starts on `http://localhost:9000`. Generate a project token in the SonarQube UI (`admin`/`admin` initially, then rotate password) and run `sonar-scanner` using `sonar-project.properties`.
