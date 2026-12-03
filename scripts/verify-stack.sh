#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

TIMEOUT_SECONDS="${TIMEOUT_SECONDS:-90}"
SONAR_TIMEOUT_SECONDS="${SONAR_TIMEOUT_SECONDS:-150}"

if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

COMPOSE_PROFILES="${COMPOSE_PROFILES:-core,intelligence,observability,ai}"
POSTGRES_USER="${POSTGRES_USER:-moneytrail}"
POSTGRES_DB="${POSTGRES_DB:-moneytrail}"
SONARQUBE_DB="${SONARQUBE_DB:-sonarqube}"
NEO4J_USER="${NEO4J_USER:-neo4j}"
NEO4J_PASSWORD="${NEO4J_PASSWORD:-dev_neo4j_change_me}"
NEO4J_HTTP_PORT="${NEO4J_HTTP_PORT:-7474}"
INTELLIGENCE_API_PORT="${INTELLIGENCE_API_PORT:-8002}"
INTERNAL_SERVICE_TOKEN="${INTERNAL_SERVICE_TOKEN:-dev-only-internal-service-token-change-in-prod}"
OLLAMA_PORT="${OLLAMA_PORT:-11434}"
PROMETHEUS_PORT="${PROMETHEUS_PORT:-9090}"
GRAFANA_PORT="${GRAFANA_PORT:-3002}"
SONARQUBE_PORT="${SONARQUBE_PORT:-9000}"
CORE_API_PORT="${CORE_API_PORT:-8081}"
WEB_PORT="${WEB_PORT:-3001}"

FAILURES=0

has_profile() {
  echo ",${COMPOSE_PROFILES}," | grep -q ",$1,"
}

wait_until() {
  local label="$1"
  local max_sec="$2"
  shift 2
  local start_ts
  start_ts="$(date +%s)"
  while true; do
    if "$@"; then
      echo "[PASS] ${label}"
      return 0
    fi
    if [ $(( "$(date +%s)" - start_ts )) -ge "${max_sec}" ]; then
      echo "[FAIL] ${label} (timeout ${max_sec}s)" >&2
      return 1
    fi
    sleep 3
  done
}

http_code() {
  curl -sS -o /dev/null -w "%{http_code}" "$@" 2>/dev/null || true
}

check_postgres() {
  docker compose exec -T postgres pg_isready -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" >/dev/null 2>&1 || return 1
  local found
  found="$(docker compose exec -T postgres psql -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -Atqc "SELECT 1 FROM pg_database WHERE datname='${SONARQUBE_DB}'" 2>/dev/null || true)"
  [ "${found}" = "1" ]
}

check_redis() {
  local out
  out="$(docker compose exec -T redis redis-cli ping 2>/dev/null || true)"
  [ "${out}" = "PONG" ]
}

check_kafka() {
  docker compose exec -T kafka /opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server localhost:29092 >/dev/null 2>&1
}

check_neo4j() {
  [ "$(http_code "http://localhost:${NEO4J_HTTP_PORT}/")" = "200" ] || return 1
  docker compose exec -T neo4j cypher-shell -a bolt://localhost:7687 -u "${NEO4J_USER}" -p "${NEO4J_PASSWORD}" "RETURN 1" >/dev/null 2>&1
}

check_intelligence_api() {
  [ "$(http_code "http://localhost:${INTELLIGENCE_API_PORT}/health")" = "200" ] || return 1
  [ "$(http_code "http://localhost:${INTELLIGENCE_API_PORT}/internal/v1/status")" = "401" ] || return 1
  [ "$(http_code -H "X-Internal-Token: wrong-token-value" "http://localhost:${INTELLIGENCE_API_PORT}/internal/v1/status")" = "403" ] || return 1
  [ "$(http_code -H "X-Internal-Token: ${INTERNAL_SERVICE_TOKEN}" "http://localhost:${INTELLIGENCE_API_PORT}/internal/v1/status")" = "200" ] || return 1
}

check_core_api() {
  [ "$(http_code "http://localhost:${CORE_API_PORT}/api/v1/health")" = "200" ]
}

check_web() {
  [ "$(http_code "http://localhost:${WEB_PORT}/api/health")" = "200" ]
}

if has_profile "core"; then
  wait_until "PostgreSQL ready + '${POSTGRES_DB}' and '${SONARQUBE_DB}' databases exist" "${TIMEOUT_SECONDS}" check_postgres || FAILURES=$((FAILURES + 1))
  wait_until "Redis PING -> PONG" "${TIMEOUT_SECONDS}" check_redis || FAILURES=$((FAILURES + 1))
  wait_until "Kafka KRaft broker API versions" "${TIMEOUT_SECONDS}" check_kafka || FAILURES=$((FAILURES + 1))

  if [ -f "services/core-api/Dockerfile" ]; then
    wait_until "core-api GET /api/v1/health -> 200" "${TIMEOUT_SECONDS}" check_core_api || FAILURES=$((FAILURES + 1))
  else
    echo "[SKIP] core-api not yet implemented (M1.2)"
  fi

  if [ -f "apps/web/Dockerfile" ]; then
    wait_until "web GET /api/health -> 200" "${TIMEOUT_SECONDS}" check_web || FAILURES=$((FAILURES + 1))
  else
    echo "[SKIP] web not yet implemented (M1.3)"
  fi
fi

if has_profile "intelligence"; then
  wait_until "Neo4j HTTP + Bolt RETURN 1" "${TIMEOUT_SECONDS}" check_neo4j || FAILURES=$((FAILURES + 1))
  wait_until "intelligence-api /health (200) & /internal/v1/status (401/403/200)" "${TIMEOUT_SECONDS}" check_intelligence_api || FAILURES=$((FAILURES + 1))
fi

if has_profile "ai"; then
  wait_until "Ollama GET /api/tags -> 200" "${TIMEOUT_SECONDS}" bash -c "[ \"\$(curl -sS -o /dev/null -w '%{http_code}' http://localhost:${OLLAMA_PORT}/api/tags 2>/dev/null || true)\" = '200' ]" || FAILURES=$((FAILURES + 1))
fi

if has_profile "observability"; then
  wait_until "OTel Collector health_check (:13133/) -> 200" "${TIMEOUT_SECONDS}" bash -c "[ \"\$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:13133/ 2>/dev/null || true)\" = '200' ]" || FAILURES=$((FAILURES + 1))
  wait_until "Prometheus /-/healthy -> 200" "${TIMEOUT_SECONDS}" bash -c "[ \"\$(curl -sS -o /dev/null -w '%{http_code}' http://localhost:${PROMETHEUS_PORT}/-/healthy 2>/dev/null || true)\" = '200' ]" || FAILURES=$((FAILURES + 1))
  wait_until "Grafana /api/health -> 200" "${TIMEOUT_SECONDS}" bash -c "[ \"\$(curl -sS -o /dev/null -w '%{http_code}' http://localhost:${GRAFANA_PORT}/api/health 2>/dev/null || true)\" = '200' ]" || FAILURES=$((FAILURES + 1))

  start_ts="$(date +%s)"
  sonar_ok=0
  last_body=""
  while true; do
    last_body="$(curl -fsS "http://localhost:${SONARQUBE_PORT}/api/system/status" 2>/dev/null || true)"
    if echo "${last_body}" | grep -q '"status":"UP"'; then
      echo "[PASS] SonarQube /api/system/status -> UP"
      sonar_ok=1
      break
    fi
    if [ $(( "$(date +%s)" - start_ts )) -ge "${SONAR_TIMEOUT_SECONDS}" ]; then
      break
    fi
    sleep 5
  done
  if [ "${sonar_ok}" -eq 0 ]; then
    if echo "${last_body}" | grep -qE '"status":"(STARTING|DB_MIGRATION_NEEDED|DB_MIGRATION_RUNNING)"'; then
      echo "[WARN] SonarQube still initializing after ${SONAR_TIMEOUT_SECONDS}s (${last_body})."
    else
      echo "[FAIL] SonarQube /api/system/status (${last_body})" >&2
      FAILURES=$((FAILURES + 1))
    fi
  fi
fi

if [ "${FAILURES}" -gt 0 ]; then
  echo "[SUMMARY] Verification FAILED with ${FAILURES} failure(s)." >&2
  exit 1
fi

echo "[SUMMARY] All required stack checks PASSED."
