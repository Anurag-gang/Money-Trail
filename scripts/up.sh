#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

PROFILES_OVERRIDE=""
SKIP_PORT_CHECK=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    --profiles)
      PROFILES_OVERRIDE="${2:-}"
      shift 2
      ;;
    --skip-port-check)
      SKIP_PORT_CHECK=1
      shift
      ;;
    *)
      echo "[ERROR] Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

if [ ! -f ".env" ]; then
  if [ ! -f ".env.example" ]; then
    echo "[ERROR] Missing both .env and .env.example in ${REPO_ROOT}" >&2
    exit 1
  fi
  cp .env.example .env
  echo "[INFO] Created .env from .env.example (local dev defaults only)."
fi

set -a
# shellcheck disable=SC1091
. ./.env
set +a

if [ -n "${PROFILES_OVERRIDE}" ]; then
  export COMPOSE_PROFILES="${PROFILES_OVERRIDE}"
else
  export COMPOSE_PROFILES="${COMPOSE_PROFILES:-core,intelligence,observability,ai}"
fi

echo "[INFO] Active Compose profiles: ${COMPOSE_PROFILES}"

MEM_BYTES="$(docker info --format '{{.MemTotal}}')"
MEM_GIB="$(awk "BEGIN { printf \"%.2f\", ${MEM_BYTES} / 1073741824 }")"
if [ "${MEM_BYTES}" -lt 8589934592 ]; then
  echo "[WARN] Docker VM memory is ${MEM_GIB} GiB (< 8 GiB recommended for full stack)."
else
  echo "[INFO] Docker VM memory: ${MEM_GIB} GiB"
fi

HAS_CORE_API=0
HAS_WEB=0
[ -f "services/core-api/Dockerfile" ] && HAS_CORE_API=1
[ -f "apps/web/Dockerfile" ] && HAS_WEB=1

SERVICES=()
PORTS=()

has_profile() {
  echo ",${COMPOSE_PROFILES}," | grep -q ",$1,"
}

if has_profile "core"; then
  SERVICES+=(postgres redis kafka)
  PORTS+=("POSTGRES_PORT:${POSTGRES_PORT:-5433}:postgres" "REDIS_PORT:${REDIS_PORT:-6380}:redis" "KAFKA_EXTERNAL_PORT:${KAFKA_EXTERNAL_PORT:-9092}:kafka")
  if [ "${HAS_CORE_API}" -eq 1 ]; then
    SERVICES+=(core-api)
    PORTS+=("CORE_API_PORT:${CORE_API_PORT:-8081}:core-api")
  else
    echo "[INFO] Deferring core-api (services/core-api/Dockerfile not yet present — M1.2)."
  fi
  if [ "${HAS_WEB}" -eq 1 ]; then
    SERVICES+=(web)
    PORTS+=("WEB_PORT:${WEB_PORT:-3001}:web")
  else
    echo "[INFO] Deferring web (apps/web/Dockerfile not yet present — M1.3)."
  fi
fi

if has_profile "intelligence"; then
  SERVICES+=(neo4j intelligence-api)
  PORTS+=("NEO4J_HTTP_PORT:${NEO4J_HTTP_PORT:-7474}:neo4j" "NEO4J_BOLT_PORT:${NEO4J_BOLT_PORT:-7687}:neo4j" "INTELLIGENCE_API_PORT:${INTELLIGENCE_API_PORT:-8002}:intelligence-api")
fi

if has_profile "ai"; then
  SERVICES+=(ollama ollama-init)
  PORTS+=("OLLAMA_PORT:${OLLAMA_PORT:-11434}:ollama")
fi

if has_profile "observability"; then
  SERVICES+=(otel-collector prometheus grafana sonarqube)
  PORTS+=("OTEL_GRPC_PORT:${OTEL_GRPC_PORT:-4317}:otel-collector" "OTEL_HTTP_PORT:${OTEL_HTTP_PORT:-4318}:otel-collector" "OTEL_HEALTH_PORT:13133:otel-collector" "PROMETHEUS_PORT:${PROMETHEUS_PORT:-9090}:prometheus" "GRAFANA_PORT:${GRAFANA_PORT:-3002}:grafana" "SONARQUBE_PORT:${SONARQUBE_PORT:-9000}:sonarqube")
fi

if [ "${SKIP_PORT_CHECK}" -eq 0 ] && command -v ss >/dev/null 2>&1; then
  RUNNING_SVCS="$(docker compose ps --services --status running 2>/dev/null || true)"
  for entry in "${PORTS[@]}"; do
    IFS=":" read -r var port svc <<< "${entry}"
    if echo "${RUNNING_SVCS}" | grep -qx "${svc}"; then
      continue
    fi
    if ss -ltn | awk '{print $4}' | grep -qE "[:.]${port}$"; then
      echo "[ERROR] Host port collision: ${var}=${port} (needed by ${svc})" >&2
      exit 1
    fi
  done
  echo "[INFO] Host port pre-check passed."
fi

if [ "${HAS_CORE_API}" -eq 1 ] && [ "${HAS_WEB}" -eq 1 ]; then
  docker compose up -d --build
else
  if printf '%s\n' "${SERVICES[@]}" | grep -qx "intelligence-api"; then
    docker compose build intelligence-api
  fi
  docker compose up -d "${SERVICES[@]}"
fi
