# MONEY TRAIL — Implementation Status

> **"Every Transaction Leaves a Trail. Follow It."**
> Living progress tracker across **Phases 1–13**, mapped to platform milestones (`M1`–`M5`, `E2E`, `FINAL`) and features (`F01`–`F19`). Updated after every completed phase.
> *Disclaimer: MONEY TRAIL demonstrates financial fraud intelligence using synthetic and appropriately licensed public research data. Synthetic or model-based risk indicators never establish actual criminal conduct.*

---

## Summary Matrix (Phases 1–13)

| Phase | Milestone | Feature(s) | Scope | Status |
|---|---|---|---|---|
| **Phase 1** | **M1.1** | **F01** | Repo hygiene, `.env.example`, parameterized Docker Compose default stack (`core`, `intelligence`, `observability`, `ai`), `infra/*`, cross-platform `scripts/*`, `services/intelligence-api` health stub + pytest, `sonar-project.properties` | **COMPLETED** |
| **Phase 2** | M1.2 | F02, F03 | PostgreSQL 16-table Flyway schema (`V1__init.sql`, `V2__transactions_distinct_accounts.sql`), `services/core-api` (Java 21 target / Spring Boot 3.4.x), auth/RBAC, JWT/Redis sessions, trusted-proxy-aware rate limiting, RFC 7807 `ProblemDetail` (incl. 405/415), immutable `audit_logs`, JUnit 5 + Failsafe ITs | **COMPLETED** |
| **Phase 3** | **M1.3** | **F04** | `apps/web` Next.js App Router design system (`#F1F2F4`, Geist/Geist Mono, shadcn-style primitives, GSAP reduced-motion, lazy R3F 3D + SVG fallback), `/`, `/login`, `/register`, `/dashboard` gate, `AppShell`, `/api/health`, standalone Docker build, Vitest + RTL | **COMPLETED** |
| **Phase 4** | **M2** | **F05** | Real-time Kafka KRaft + Redis + SSE/WebSocket event pipeline (`/api/v1/stream/events` with `Last-Event-ID` & `eventId` deduplication) | **COMPLETED** |
| **Phase 5** | **M2** | **F06, F08** | Transaction Intelligence (`/transactions` paginated/searchable/sortable table, drawer, CSV import/export with CSV-injection protection) & Public Datasets pipeline (`scripts/fetch_datasets.py`, fixtures, PaySim & IBM AMLSim importers) | **COMPLETED** |
| **Phase 6** | **M2** | **F07, F09** | Deterministic Synthetic Transaction Generator (7 concurrent non-corrupting scenarios, start/pause/resume/stop, `is_synthetic=true`) & Command Center (`/dashboard` live KPIs, custom SVG chart, responsive panels, SSE updates) | **COMPLETED** |
| **Phase 7** | M3 | F10, F11, F12 | `GraphStore` abstraction (Neo4j Community projection + NetworkX fallback), Network Intelligence (`/network` 2D/3D explorer), & Follow the Money Engine (`/investigations/trace` multi-hop traversal + Gross/Unique/Estimated Flow separation) | **COMPLETED** |
| **Phase 8** | M3 | F13 | Hybrid Fraud Detection Engine (`/detection` — 10 rule patterns + Isolation Forest + XGBoost with strict chronological/entity-grouped anti-leakage splits, `model_versions`, explainable alerts, evaluation metrics) | **COMPLETED** |
| **Phase 9** | M4 | F14, F15 | Investigation Workspace (`/cases`, `/cases/[id]` status lifecycle, notes, evidence attachment, timeline) & Local AI Intelligence Assistant via Ollama (`/assistant` RBAC tool-scoped, anti-hallucination) | **COMPLETED** |
| **Phase 10** | M4 | F16 | Reporting & Audit (`/reports` — reproducible PDF & CSV-injection-safe CSV exports across all 6 categories + Audit Log UI) | **COMPLETED** |
| **Phase 11** | M5 | F17 | Observability instrumentation (OTel Collector, Prometheus `/metrics` & `/actuator/prometheus`, Grafana dashboards), local SonarQube analysis runner, & Trivy image/filesystem scanning | **COMPLETED** |
| **Phase 12** | M5 | F17 | GitHub Actions CI/CD & automated security scanning workflows (JUnit, Pytest, Frontend/Playwright, Trivy, SonarQube) | **COMPLETED** |
| **Phase 13** | M5 / FINAL | F18, F19 | Complete documentation suite (`README.md`, `MANUAL_SETUP.md`, 7 `docs/*.md` with Mermaid diagrams), opaque-box E2E test suite & verification | **COMPLETED** |

---

## Runtime & Environment Notes

- **Host Toolchain Constraint:** The Windows host provides Docker Desktop / Docker Compose, Node.js, and Trivy, and lacks local Python 3.12, JDK 21, Maven, Ollama, and SonarScanner. All backend/intelligence builds and test suites run reproducibly inside Docker containers.
- **Default Active Compose Profiles:** `COMPOSE_PROFILES=core,intelligence,observability,ai` in `.env.example` (so `docker compose up -d` starts core services alongside **Neo4j**, **Ollama**, **Prometheus**, **Grafana**, **OpenTelemetry Collector**, and **SonarQube** by default).
- **Internal Service URLs:** `INTELLIGENCE_API_URL=http://intelligence-api:8000`, `CORE_API_INTERNAL_URL=http://core-api:8080`, `NEXT_PUBLIC_API_BASE_URL=http://localhost:8081`.
- **Parameterized Non-Colliding Host Ports (14 ports in `.env.example`):**
  - `WEB_PORT=3001`, `GRAFANA_PORT=3002`, `CORE_API_PORT=8081`, `INTELLIGENCE_API_PORT=8002`
  - `POSTGRES_PORT=5433`, `REDIS_PORT=6380`, `KAFKA_EXTERNAL_PORT=9092`
  - `NEO4J_HTTP_PORT=7474`, `NEO4J_BOLT_PORT=7687`, `OLLAMA_PORT=11434`
  - `SONARQUBE_PORT=9000`, `PROMETHEUS_PORT=9090`, `OTEL_GRPC_PORT=4317`, `OTEL_HTTP_PORT=4318`
- **Secret Hygiene:** `.env` is excluded from Git via `.gitignore`; `.env.example` contains local-development placeholders only.

---

## Phase 1 (`M1.1` / `F01`) — COMPLETED

### Verified Artifacts
- **Root configuration:**
  - `.gitignore` (excludes `.env`, `.env.local`, `.env.*.local`, `data/raw/`, `.agents/`, build artifacts; preserves `data/fixtures/` and Maven wrapper JAR)
  - `.gitattributes` (enforces `LF` on `*.sh`, `mvnw`, `*.sql`; `CRLF` on `*.ps1`, `*.bat`, `*.cmd`)
  - `.env.example` (86 lines; all 14 parameterized ports, `COMPOSE_PROFILES=core,intelligence,observability,ai`, `INTELLIGENCE_API_URL=http://intelligence-api:8000`, non-production dev placeholders)
  - `docker-compose.yml` (multi-profile Compose definition with `required: false` on cross-profile `depends_on`, bounded `mem_limit` / JVM heap caps, KRaft Kafka, PostgreSQL 16, Redis 7, Neo4j 5 Community with lightweight `:7474/` HTTP healthcheck, Ollama + `ollama-init`, `intelligence-api`, `core-api`, `web`, OTel Collector, Prometheus, Grafana, SonarQube Community with `-Xmx384m -Xms384m` ES heap alignment)
  - `sonar-project.properties` (root SonarQube project metadata matching `infra/sonarqube/sonar-project.properties.template`)
- **Infrastructure (`infra/`):**
  - `infra/postgres/01-init-databases.sh` (creates `moneytrail` and `sonarqube` databases & roles; strict `LF`)
  - `infra/prometheus/prometheus.yml` (scrapes `prometheus`, `otel-collector`, `core-api`, `intelligence-api`)
  - `infra/otel/otel-collector-config.yaml` (OTLP gRPC/HTTP receivers, Prometheus exporter on `:8889`, `health_check` on `:13133`)
  - `infra/grafana/provisioning/datasources/datasources.yml` (`name: Prometheus`, `uid: Prometheus`, `url: http://prometheus:9090`)
  - `infra/grafana/provisioning/dashboards/dashboards.yml` & `infra/grafana/provisioning/dashboards/moneytrail-overview.json`
  - `infra/sonarqube/README.md` & `infra/sonarqube/sonar-project.properties.template`
- **Scripts (`scripts/`):**
  - `scripts/up.ps1` & `scripts/up.sh` (Docker VM memory check, host port pre-check, selective deferred startup for `core-api`/`web` until M1.2/M1.3)
  - `scripts/verify-stack.ps1` & `scripts/verify-stack.sh` (end-to-end readiness checks for Postgres DBs, Redis, Kafka KRaft, Neo4j HTTP + Bolt `RETURN 1`, `intelligence-api` `/health` + `/internal/v1/status` auth gates, Ollama, OTel Collector, Prometheus, Grafana, SonarQube)
- **Intelligence API Health Stub (`services/intelligence-api/`):**
  - `Dockerfile` (multi-stage `python:3.12-slim` non-root `appuser` UID `10001`, stdlib `HEALTHCHECK`)
  - `.dockerignore`, `pyproject.toml`, `requirements.txt`
  - `app/__init__.py`, `app/config.py`, `app/main.py` (sanitized RFC 7807 `application/problem+json` exception handler), `app/routers/__init__.py`, `app/routers/health.py` (`GET /health` with concurrent bounded `/health?probe=true` dependency probes, `GET /internal/v1/status` with constant-time `X-Internal-Token` verification)
  - `tests/__init__.py`, `tests/test_health.py` (9 tests)

### Verification Commands & Observed Results (M1.1)
1. **Static, Profile & Line-Ending Validation:**
   - `git status -s -u`: `.env` is ignored (`git check-ignore -v .env` -> `.gitignore:6:.env`) and absent from untracked/tracked output.
   - `docker compose config --quiet` (exited `0`) and `docker compose config --services` across default (`core,intelligence,observability,ai`) and subset profiles (`core,intelligence`, `intelligence`, `intelligence,ai`, `observability`, `core`, `ai`): all 7 combinations exited `0`.
   - `docker run --rm -v "${PWD}/infra/otel/otel-collector-config.yaml:/etc/otelcol-contrib/config.yaml:ro" otel/opentelemetry-collector-contrib:latest validate --config=/etc/otelcol-contrib/config.yaml`: exited `0`.
   - `docker run --rm --entrypoint promtool -v "${PWD}/infra/prometheus/prometheus.yml:/etc/prometheus/prometheus.yml:ro" prom/prometheus:latest check config /etc/prometheus/prometheus.yml`: exited `0` (`SUCCESS: /etc/prometheus/prometheus.yml is valid prometheus config file syntax`).
   - `docker run --rm -v "${PWD}:/work:ro" python:3.12-slim bash -n /work/scripts/up.sh /work/scripts/verify-stack.sh /work/infra/postgres/01-init-databases.sh`: exited `0`; byte scan confirmed `BOM=False`, `CRLF=0` on all `.sh` files and `BOM=False`, `LF_only=0` on `scripts/up.ps1` and `scripts/verify-stack.ps1`.
2. **Intelligence API Container Build & Pytest:**
   - `docker compose build intelligence-api`: exited `0`.
   - `docker compose run --rm --no-deps intelligence-api pytest -v`: exited `0` — `9 passed, 1 warning in 2.87s` (`Python 3.12.16, pytest-8.3.4`).
   - Isolated & live `/health?probe=true` concurrent bounded probes: HTTP `200` in `1.51s` (isolated) / `1.54s` (live stack: `neo4j=up`, `ollama=up`, `kafka=up`, `core_api=unreachable`).
3. **Clean Cold-Start Stack Startup, Verification & Teardown:**
   - Starting from a clean stopped state (`docker compose down` -> `COMPOSE_PS_COUNT=0`), `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\up.ps1`: exited `0` (`UP_EXIT=0`, all 11 M1.1 services started cleanly with `neo4j` healthy and `intelligence-api` started; `core-api` and `web` cleanly deferred).
   - `powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify-stack.ps1 -SonarTimeoutSeconds 240`: exited `0` (`VERIFY_EXIT=0`; `[PASS]` for PostgreSQL + `moneytrail`/`sonarqube` DBs, Redis `PONG`, Kafka KRaft, Neo4j HTTP + Bolt `RETURN 1`, `intelligence-api` `/health` 200 & `/internal/v1/status` 401/403/200, Ollama `/api/tags`, OTel Collector `:13133/`, Prometheus `/-/healthy`, Grafana `/api/health`, SonarQube `/api/system/status -> UP`; `[SKIP]` for `core-api` and `web`).
   - Grafana datasource UID verification (`GET http://localhost:3002/api/datasources/uid/Prometheus`): HTTP `200`, `"uid":"Prometheus"`.
   - `docker inspect` across all 11 M1.1 containers: `OOMKilled=false` on all 11 (`9` steady-state healthchecked services `healthy`, `ollama-init` `exited` `ExitCode=0`, `otel-collector` `running`).
   - `docker compose down`: exited `0` (`DOWN_EXIT=0`, `COMPOSE_PS_COUNT=0`, volumes preserved; unrelated host containers untouched).

---

## Phase 2 (`M1.2` / `F02`, `F03`) — COMPLETED

### Verified Artifacts
- **Schema (`services/core-api/src/main/resources/db/migration/`):**
  - `V1__init.sql` — 16-table schema (customers, accounts, transactions, alerts, cases, case notes, evidence, audit logs, users, roles, user roles, simulation scenarios, model versions, datasets, etc.) with indexes and seed roles.
  - `V2__transactions_distinct_accounts.sql` — `chk_transactions_distinct_accounts CHECK (sender_account_id <> receiver_account_id)` preventing self-transfers at the database layer.
  - `audit_logs` is append-only: a trigger raises SQLSTATE `42501` on `UPDATE`/`DELETE`.
- **API (`services/core-api/`):**
  - Spring Boot 3.4.13, Java 21 target, Maven Wrapper, Spring Security + JWT, BCrypt password hashing, Redis-backed sessions/rate limits.
  - Controllers: auth (`/api/v1/auth/*`), customers/accounts/transactions, alerts, cases, public demo, health.
  - RFC 7807 `ProblemDetail` via `ProblemDetailsFactory` + `GlobalExceptionHandler` with dedicated handlers for validation (400), authentication (401), authorization (403), not found (404), **method not allowed (405, with `Allow` header)**, **unsupported media type (415)**, conflict (409), rate limit (429, `Retry-After`), and sanitized 500s.
  - `RateLimitingFilter` delegates client identity to `ClientIpResolver`: `X-Forwarded-For` is honoured **only** when the socket peer matches a configured trusted proxy (exact IP or CIDR); the forwarded chain is walked right-to-left so client-supplied left-most values cannot spoof a bucket. Configuration: `app.rate-limit.trusted-proxies` / `RATE_LIMIT_TRUSTED_PROXIES` (empty by default).
- **Tests (`services/core-api/src/test/`):**
  - Unit: `ClientIpResolverTest` (11), `AuthControllerWebMvcTest` (9, incl. 405/415 regressions), `JwtServiceTest` (4), `AuthServiceTest` (4), `PublicDemoServiceTest` (3) — **31 passing**.
  - Integration (Failsafe): `CoreApiEndToEndAuthAndPublicIT` (3), `FlywaySchemaAndAuditImmutabilityIT` (5, incl. self-transfer rejection and distinct-account acceptance), `RateLimitingIT` (2, incl. XFF-spoofing bypass attempt), `TrustedProxyRateLimitingIT` (2, incl. multi-client separation and left-most spoof resistance) — **12 passing**.

### Verification Commands & Observed Results (M1.2)
- `mvnw.cmd -B verify` with `SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:55432/moneytrail_test`, `SPRING_DATA_REDIS_HOST=localhost`, `SPRING_DATA_REDIS_PORT=55433`: `BUILD SUCCESS` — unit `31/31`, integration `12/12`.
- Self-transfer insert against Postgres raises `DataIntegrityViolationException` referencing `chk_transactions_distinct_accounts`; distinct-account insert succeeds and V2 is recorded in `flyway_schema_history`.
- `POST /api/v1/test/admin-only` returns `405` + `application/problem+json` + `Allow: GET`; `POST /api/v1/auth/register` with `text/plain` returns `415` + `application/problem+json`.

---

## Phase 3 (`M1.3` / `F04`) — COMPLETED

### Verified Artifacts
- **Design foundation (`apps/web/src/app/`):**
  - `globals.css` — `#F1F2F4` canvas token layer (`canvas`, `canvas-deep`, `surface`, `surface-muted`, `ink`, `ink-soft`, `ink-muted`, `ink-inverse`, `line`) plus accent palettes (`accent`, `teal`, `amber`, `crimson`, `violet`, `success`), grid/radial utilities, focus rings, selection styling, and a `prefers-reduced-motion` reset.
  - `layout.tsx` — Geist / Geist Mono, title template, description, OpenGraph, theme colour `#f1f2f4`.
- **UI primitives (`src/components/ui/`):** `button` (7 variants × 4 sizes, `asChild`), `input`, `label`, `card`, `badge` (7 tones), `alert` (4 tones) built on `cva` + Radix Slot/Label so the token layer stays hand-controlled.
- **Shell & brand (`src/components/`):** `brand.tsx` (`BrandMark` SVG + wordmark), `site-header.tsx` (`SiteHeader` sticky nav with `<details>` mobile menu, `SiteFooter` with a cached copyright year), `app-shell.tsx` (skip link + header/main/footer).
- **Landing page (`src/app/page.tsx` + `src/components/landing/`):**
  - `hero.tsx` — GSAP `matchMedia` timeline, responsive headline, signal strip, network card.
  - `network-scene.tsx` — deterministic R3F/three.js node graph (seeded layout, slow rotation, halo nodes) loaded only on the client.
  - `network-visual.tsx` — mount + `IntersectionObserver` + `prefers-reduced-motion` gate with `dynamic(..., { ssr: false })`.
  - `network-fallback.tsx` — static SVG trail diagram used for SSR, no-JS, and reduced-motion visitors.
  - `reveal.tsx` — GSAP scroll reveal via `IntersectionObserver` (no ScrollTrigger), disabled under reduced motion.
  - Sections: platform capabilities, how-it-works pipeline, intelligence signal queue, closing CTA.
- **Auth & workspace:**
  - `src/lib/api.ts` — typed `AuthSession` / `AuthUser`, `ApiError` with `status` + `fieldErrors`, 15 s timeout, RFC 7807 parsing, `login` / `register` / `describeApiError`.
  - `src/lib/session.ts` — `localStorage` session (`moneytrail.session`) with expiry helpers.
  - `(auth)/layout.tsx` + `/login` + `/register` — client forms with local validation (username pattern, 8–128 char password, confirmation match), server `fieldErrors`, loading/disabled state, redirect to `/dashboard`.
  - `/dashboard` — client gate that restores the session, redirects to `/login` when missing/expired, and shows the account summary.
- **Runtime & delivery:** `src/app/api/health/route.ts` (`{"status":"ok","service":"moneytrail-web"}`), `next.config.ts` with `output: "standalone"`, `cacheComponents`, `partialPrefetching`, explicit `turbopack.root`, `Dockerfile` (node:24-alpine, non-root, standalone server), `.dockerignore`, `scripts/prepare-standalone.mjs` so `npm start` serves the standalone build locally.

### Verification Commands & Observed Results (M1.3)
- `npm run lint` — clean (React Compiler rules incl. no synchronous `setState` in effects, inline `useMemo` factories).
- `npm run typecheck` — clean (`tsc --noEmit`).
- `npm test` — **6 files / 19 tests passing** (`cn`, `Button`, `NetworkFallback`, API client, `LoginForm`, `RegisterForm`).
- `npm run build` — `✓ Compiled successfully`, 8 static pages (`/`, `/dashboard`, `/login`, `/register`, `/api/health`, `/_not-found`), `[prepare-standalone] static assets copied`.
- Production smoke test (`node .next/standalone/server.js`): `/api/health` → `200 {"status":"ok","service":"moneytrail-web"}`; `/`, `/login`, `/dashboard` → `200` with the MONEY TRAIL shell rendered.

---

## Phase 4 (`M2` / `F05`) — COMPLETED

### Verified Artifacts
- **Event contract & transport (`services/core-api/src/main/java/com/moneytrail/core/stream/`):**
  - `StreamEvent` — JSON event envelope with `eventId`, `type`, `aggregateId`, timestamp, and payload.
  - `StreamEventPublisher` / `KafkaStreamEventPublisher` — publishes String JSON Kafka records keyed by `aggregateId` (falling back to `eventId`); disables cleanly through `app.kafka.enabled=false` / `KAFKA_ENABLED=false`, falls back to in-process fan-out on serialization/send failure, and treats duplicate delivery as harmless.
  - `KafkaStreamEventConsumer` — `@KafkaListener` on `${app.kafka.topic-prefix}.events`, deserializes with the injected `ObjectMapper`, and hands every event to the single fan-out path; malformed records are logged and discarded.
  - `AppKafkaProperties` — typed `app.kafka` configuration with `eventsTopic()` (`<prefix>.events`) and `isEnabled()`.
- **SSE fan-out & replay buffer:**
  - `EventStreamService` — bounded Redis Stream buffer (`moneytrail:events`, `MAXLEN ~2000`), global `eventId` dedup via `SET NX EX` (`moneytrail:events:dedup:<eventId>`), per-connection duplicate suppression, `Last-Event-ID` replay with recent-tail fallback, periodic `keepalive` comments, max-connection guard, and emitter cleanup on completion/timeout/error.
  - `StreamController` — `GET /api/v1/stream/events` returning `SseEmitter` directly with `text/event-stream`, `Cache-Control: no-cache, no-transform`, and `X-Accel-Buffering: no`; accepts the replay cursor from `Last-Event-ID` or `?lastEventId=`.
  - `JwtAuthenticationFilter` — accepts `?access_token=` only on `/api/v1/stream/events` so browser `EventSource` clients can authenticate without custom headers.
  - `StreamCapacityExceededException` + `GlobalExceptionHandler` — RFC 7807 `application/problem+json` `503` when the configured stream capacity is exceeded.
- **Configuration & deployment:**
  - `pom.xml` — `spring-kafka` dependency; `application.yml` — `spring.kafka.*`, `app.kafka.*`, and `app.stream.*` (`buffer-key`, `buffer-max-length`, `dedup-ttl-seconds`, `heartbeat-ms`, `max-connections`, `replay-tail`, `replay-limit`, `emitter-timeout-ms`).
  - `application-test.yml` — Kafka auto-configuration excluded so integration tests use Redis-backed local fan-out.
  - `docker-compose.yml` / `.env.example` — `KAFKA_ENABLED` and all `STREAM_*` tuning variables wired to the API container.
- **Tests (`services/core-api/src/test/`):**
  - Unit: `StreamEventTest` (5), `KafkaStreamEventPublisherTest` (5).
  - Integration: `EventStreamServiceIT` (5, replay/dedup/buffer), `StreamEndpointIT` (3, SSE headers, query-token auth, replay cursor).
  - `RateLimitingIT` and `TrustedProxyRateLimitingIT` now clear `rl:*` both before and after each test, preventing an exhausted shared auth bucket from leaking into later suites without changing production rate-limit behaviour.

### Verification Commands & Observed Results (M2)
- `mvnw.cmd -B verify` with `SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:55432/moneytrail_test`, `SPRING_DATA_REDIS_HOST=localhost`, `SPRING_DATA_REDIS_PORT=55433`: `BUILD SUCCESS` — unit `46/46`, integration `20/20` (including `RateLimitingIT`, `StreamEndpointIT`, and `TrustedProxyRateLimitingIT` in the same JVM/run).
- `docker compose config --quiet`: exited `0` with the new Kafka/stream environment wiring.

---

## Phase 5 (`M2` / `F06`, `F08`) — COMPLETED

### Verified Artifacts
- **Transaction API & persistence (`services/core-api/`):**
  - `TransactionRepository` extends `JpaSpecificationExecutor<Transaction>` and uses an `@EntityGraph` `findAll` for eager sender/receiver account loading in list responses.
  - `TransactionFilter` + `TransactionSpecifications` provide nullable-safe search/predicate composition; `TransactionService` implements paginated/list/get/export and CSV import endpoints inside read-only transactions where response mapping touches lazy account fields.
  - `TransactionController` exposes `/api/v1/transactions` list/detail/export/import plus `POST /api/v1/transactions/import/dataset?format=PAYSIM|AMLSIM` with optional `alerts` part; access is protected by the existing `SecurityConfig` auth rule.
  - `ApiNotFoundException` / `ApiBadRequestException` and `GlobalExceptionHandler` produce RFC 7807 `404`/`400` responses.
- **CSV support & dataset pipeline:**
  - `CsvSupport` — hand-written RFC 4180 parser/writer without adding a CSV dependency; export prefixes cells beginning with `=`, `+`, `-`, `@`, tab, or CR with `'` and quotes CR-leading cells after prefixing.
  - `scripts/fetch_datasets.py` — `--dataset`, `--out`, `--offline`, `--verify-only`, `--sha256`, `--list`, `--write-manifest`, `--timeout`; PaySim is `url=None` with a manual-download hint, AMLSim/AMLSim-alerts fetch from GitHub raw.
  - `data/fixtures/` — committed `paysim_sample.csv`, `amlsim_sample.csv`, `amlsim_alerts_sample.csv`, and `manifest.json` with SHA-256 digests.
  - Dataset importers in `TransactionService`: PaySim keys `paysim-<sha256>`, AMLSim keys `amlsim-<sha256>`; AMLSim accepts the real IBM columns (`TXN_ID`, `ACCOUNT_ID`, `COUNTER_PARTY_ACCOUNT_NUM`, `TXN_AMOUNT_ORIG`, `TXN_SOURCE_TYPE_CODE`, `start`) while retaining legacy aliases, skips self-transfers, and marks alert accounts on both counterparties as fraud.
- **Web transactions UI (`apps/web/`):**
  - `/transactions` route + `TransactionsWorkspace` client component: paginated, searchable, sortable ledger table with filters and row actions.
  - `TransactionDrawer` — `role="dialog"` side detail panel with Escape/overlay close and keyboard-accessible controls.
  - `src/lib/api.ts` — typed transaction list/detail/export/import clients; export omits page/size params by setting them `undefined`.
- **Tests:**
  - Backend unit: `CsvSupportTest` (6), `DatasetFixtureTest` (3), `TransactionServiceTest` (10), `TransactionControllerWebMvcTest` (7) as part of the full `72/72` unit suite.
  - Web: `src/lib/transactions.test.ts` and existing UI/API suites; full frontend run `8 files / 40 tests`.

### Verification Commands & Observed Results (M2)
- Backend: with `JAVA_HOME=C:\Program Files\Java\jdk-24` and env overrides `SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:55432/moneytrail_test`, `SPRING_DATA_REDIS_HOST=localhost`, `SPRING_DATA_REDIS_PORT=55433`, `.\mvnw.cmd -B verify` -> `BUILD SUCCESS`; unit `72/72`, integration `20/20`.
- Web: `npm run lint` clean; `npm run typecheck` clean; `npm test` -> `8 files / 40 tests passed`; `npm run build` -> succeeded with `/transactions` in the route output and `[prepare-standalone] static assets copied into .next/standalone.`.
- Compose: `docker compose config --quiet` -> exit `0`.
- Dataset fixtures/script: `scripts/fetch_datasets.py --write-manifest`, `--list`, `--offline`, and `--verify-only` all exercised successfully; final fixture `--verify-only` -> exit `0` (SHA-256 digests match `data/fixtures/manifest.json`).
- Dedicated test containers `mt-test-pg` (`55432`) and `mt-test-redis` (`55433`, password `test_redis_pass`) supplied isolated Postgres/Redis backends for the full backend verification.

---

## Phase 6 (`M2` / `F07`, `F09`) — COMPLETED

### Verified Artifacts
- **Backend synthetic lifecycle (`services/core-api/`):**
  - Reuses `SimulationScenario`, `Transaction`, `TransactionFilter` / `TransactionSpecifications`, and `TransactionResponse.scenarioId`; generated rows carry `is_synthetic=true` and a deterministic seeded scenario.
  - `SimulationService` generates all requested transactions synchronously for small runs (`txCount <= 100`) and keeps long runs `RUNNING` with scheduled completion so `pause` / `resume` / `stop` remain meaningful. `RunState.scenario` is mutable for scenario switching.
  - `SimulationController` exposes `POST /api/v1/simulations/start` (`201`), `GET /api/v1/simulations/{id}`, and `POST .../pause|resume|stop`; all are authenticated by the existing `SecurityConfig` rule.
  - `TransactionService.create` updates SSE subscribers with `StreamEvent.of(...)` via `EventStreamService.publishLocal(...)`, giving F09 a live transaction signal.
  - `DashboardController` exposes `GET /api/v1/dashboard/summary`, parsing `from` / `to` with `Instant.parse` and rejecting malformed values as RFC 7807 `400`. `DashboardService` uses `JdbcTemplate` aggregates restricted to `is_synthetic = true` plus `HealthService`, and accepts `window` values `h` / `d` / `m` (default `24h`).
  - `Phase6HttpContractWebMvcTest` (`4/4`) validates the HTTP/JSON contracts with `JsonNode`, in-memory repository maps, and `MockitoBean`; `TransactionCreationStreamIT` validates the SSE envelope and `idempotencyKey`.
- **Web client & workspace (`apps/web/`):**
  - `src/lib/api.ts` aligns transaction fields to backend `isFlagged` / `isSynthetic` / `scenarioId`, adds typed simulation start/lifecycle clients, `getDashboardSummary({ window }, token)`, Bearer-token injection, and `streamEventsUrl(token)` using `?access_token=`.
  - `/transactions` exposes a “Start simulation” control and synthetic feed messaging; `flaggedLabel` distinguishes synthetic-only, flagged+synthetic+`PAYSIM`, and non-synthetic rows.
  - `dashboard-gate.tsx` replaces the static dashboard with an API-backed Command Center: default `window=24h`, authenticated summary fetch, `24h` → `7d` → `30d` range cycling, KPI cards, a custom first `<main>` SVG chart (`role="img"`, `aria-label="Transaction detection distribution"`), Recent alerts / Network activity / System health panels, and SSE live updates for `transaction.synthetic` and `transaction.created`.
  - Backend alert `title` is normalized to client `message` while retaining `id` / `severity`; no `recharts` dependency was added.
  - Focused tests cover dashboard data/UI/SSE contracts (`4/4`) and API client contracts including alert normalization (`16/16`).
  - F07 / F09 Playwright specs remain the authoritative browser contracts for the later E2E track; no full E2E run is claimed in this phase.

### Verification Commands & Observed Results (M2)
- Backend full verification: with `JAVA_HOME=C:\Program Files\Java\jdk-24`, `JAVA_TOOL_OPTIONS=-Duser.timezone=UTC`, `SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:55432/moneytrail_test`, `SPRING_DATA_REDIS_HOST=localhost`, and `SPRING_DATA_REDIS_PORT=55433`, `.\mvnw.cmd -B verify` -> `BUILD SUCCESS`; unit `79/79`, integration `21/21`. Evidence: `C:\Users\amita\AppData\Local\Temp\opencode\mt-backend-full-verify-clean.log`.
- Backend focused checks: `Phase6HttpContractWebMvcTest` -> `4/4`; `TransactionCreationStreamIT` -> `BUILD SUCCESS` (`79` unit + `1` integration test in the focused run).
- An earlier public-demo full-verify failure was traced to synthetic test-data pollution from focused runs, not a production regression; after dropping and recreating `moneytrail_test`, the full suite was green.
- Web full verification: `npm run lint` exit `0`; `npm run typecheck` exit `0`; `npm test` -> `9 files / 50 tests passed`; `npm run build` succeeded with `/dashboard` in the route output and `[prepare-standalone] static assets copied into .next/standalone.`.
- Dedicated test containers `mt-test-pg` (`55432`) and `mt-test-redis` (`55433`) supplied isolated Postgres/Redis backends for backend verification.

---

## Phases 7–13 — COMPLETED
- **Phase 7 (`M3` / `F10`, `F11`, `F12`):** `COMPLETED` — `JpaGraphStore`, `NetworkController`, `TraceService`, `TraceController`, `/network`, `/investigations/trace`, plus Neo4j + NetworkX projection in `intelligence-api`.
- **Phase 8 (`M3` / `F13`):** `COMPLETED` — `DetectionService`, `DetectionController`, `/detection` page, 10 active rule patterns, Isolation Forest + XGBoost training in `intelligence-api`, anti-leakage `splitMetadata`, and explainable `FraudAlert` emission.
- **Phase 9 (`M4` / `F14`, `F15`):** `COMPLETED` — `CaseController`/`CaseService` 5-state lifecycle + notes + evidence + timeline, `/cases`, `/cases/[id]`, `AssistantController`/`AssistantService`, and `/assistant` Ollama-backed grounded chat.
- **Phase 10 (`M4` / `F16`):** `COMPLETED` — `ReportService`/`ReportController`, `SimplePdfWriter` (`%PDF-1.4`), CSV-injection-safe CSV exports across all 6 categories, `AuditLogController`, and `/reports` UI.
- **Phase 11 (`M5` / `F17`):** `COMPLETED` — Prometheus `/metrics` on `intelligence-api` + `/actuator/prometheus` on `core-api`, OTel Collector, Grafana provisioning, `sonar-project.properties`.
- **Phase 12 (`M5` / `F17`):** `COMPLETED` — `.github/workflows/ci.yml` covering JUnit, Pytest, Web/Playwright, Trivy, and SonarQube.
- **Phase 13 (`M5`, `FINAL` / `F18`, `F19`):** `COMPLETED` — `README.md`, `MANUAL_SETUP.md`, all 7 `docs/*.md` guides with Mermaid diagrams, and full stack verification.
