# MONEY TRAIL — System Architecture

## 1. High-Level Component Architecture

MONEY TRAIL separates transactional persistence and RBAC enforcement (`core-api`), graph/ML/LLM intelligence (`intelligence-api`), and the interactive investigator terminal (`apps/web`).

```mermaid
flowchart TB
  subgraph Client["Investigator Browser"]
    UI["Next.js App Router (:3001)"]
  end

  subgraph Core["Core Platform (profile: core)"]
    API["Core API - Spring Boot 3.4 / Java 21 (:8081)"]
    PG[(PostgreSQL 16 + Flyway)]
    Redis[(Redis 7 - Sessions, Rate Limit, SSE Buffer)]
    Kafka[Apache Kafka 3.8 KRaft]
  end

  subgraph Intel["Intelligence Engine (profile: intelligence, ai)"]
    FastAPI["Intelligence API - Python 3.12 (:8002)"]
    Neo4j[(Neo4j 5 Community)]
    Ollama["Ollama Local LLM (:11434)"]
  end

  subgraph Obs["Observability (profile: observability)"]
    OTel["OpenTelemetry Collector (:4317)"]
    Prom["Prometheus (:9090)"]
    Graf["Grafana (:3002)"]
  end

  UI -->|HTTPS/HTTP + JWT + SSE| API
  API --> PG
  API --> Redis
  API <--> Kafka
  API -->|X-Internal-Token| FastAPI
  FastAPI --> Neo4j
  FastAPI --> Ollama
  API --> OTel
  API --> Prom
  FastAPI --> Prom
  Prom --> Graf
```

## 2. Real-Time Event Pipeline

1. Transactions ingested via `/api/v1/transactions`, CSV import, or the synthetic simulation engine are persisted in PostgreSQL (`transactions` table) and scored by `DetectionService`.
2. Events (`transaction.created`, `transaction.synthetic`, `alert.created`, `simulation.updated`) are published to Kafka (`moneytrail.events`) and buffered in Redis Streams (`moneytrail:events`, bounded `MAXLEN ~2000`) with `eventId` deduplication.
3. Authenticated SSE clients on `GET /api/v1/stream/events` receive real-time pushes and replay missed events via `Last-Event-ID`.

## 3. Graph & Traversal Architecture

- `GraphStore` exposes a unified contract for `/api/v1/network/graph` and `/api/v1/network/rebuild`.
- `intelligence-api` projects `:Account` nodes (with uniqueness constraint) and `:TRANSFERRED` relationships into Neo4j, falling back seamlessly to NetworkX when Neo4j is disabled or unavailable.
- `TraceService` performs multi-hop BFS/DFS traversal to compute **Gross Volume**, **Unique Transaction Sum**, **Estimated Fund Flow**, circular paths, and intermediary accounts.
