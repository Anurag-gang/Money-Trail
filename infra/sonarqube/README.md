# Local SonarQube Setup & Analysis Guide

MONEY TRAIL runs SonarQube Community Edition locally via Docker Compose (`sonarqube` service on profile `observability`, backed by the `sonarqube` PostgreSQL database).

## Prerequisites

1. **WSL2 / Linux `vm.max_map_count`:** Elasticsearch embedded inside SonarQube requires `vm.max_map_count >= 262144`:
   ```powershell
   wsl -d docker-desktop sysctl -w vm.max_map_count=262144
   ```
2. **Bounded JVM Memory (7.467 GiB Docker Desktop VM):** `docker-compose.yml` configures:
   - `SONAR_WEB_JAVAOPTS=-Xmx384m -Xms128m`
   - `SONAR_CE_JAVAOPTS=-Xmx384m -Xms128m`
   - `SONAR_SEARCH_JAVAOPTS=-Xmx384m -Xms384m -XX:MaxDirectMemorySize=128m`

## Generating a Local Analysis Token

1. Wait for `http://localhost:9000/api/system/status` to report `"status":"UP"` (initial schema migration takes ~60–120s).
2. Sign in with default bootstrap credentials (`admin` / `admin`) and set a new local password when prompted.
3. Navigate to **My Account -> Security -> Generate Tokens**, create a project/global analysis token, and place it in your local gitignored `.env` as `SONAR_TOKEN=...`.
4. Copy `infra/sonarqube/sonar-project.properties.template` to `sonar-project.properties` (or pass `-Dsonar.*` flags via `scripts/run-sonar.*` in M5).
