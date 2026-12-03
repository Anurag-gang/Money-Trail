"""Health and internal service status endpoints."""

from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timezone
import hmac
import socket
from typing import Any, Callable
from urllib.parse import urlparse
import urllib.request

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status

from app.config import Settings, get_settings

router = APIRouter(tags=["health"])
PROBE_WAIT_TIMEOUT_SECONDS = 1.5


def verify_internal_token(
    x_internal_token: str | None = Header(default=None, alias="X-Internal-Token"),
    settings: Settings = Depends(get_settings),
) -> None:
    """Verify constant-time internal service token for /internal/v1/* endpoints."""
    if x_internal_token is None or not x_internal_token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing X-Internal-Token header",
        )
    if not hmac.compare_digest(
        x_internal_token.strip(), settings.internal_service_token
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid X-Internal-Token header",
        )


def _tcp_probe(host: str, port: int, timeout: float = 1.0) -> str:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return "up"
    except OSError:
        return "unreachable"


def _http_probe(url: str, timeout: float = 1.0) -> str:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as response:
            return "up" if 200 <= response.status < 400 else "unreachable"
    except Exception:
        return "unreachable"


def _probe_neo4j(uri: str) -> str:
    parsed = urlparse(uri)
    host = parsed.hostname
    port = parsed.port or 7687
    if not host:
        return "unreachable"
    return _tcp_probe(host, port)


def _probe_kafka(bootstrap_servers: str) -> str:
    first_broker = bootstrap_servers.split(",")[0].strip()
    if ":" not in first_broker:
        return "unreachable"
    host, port_str = first_broker.rsplit(":", 1)
    try:
        port = int(port_str)
    except ValueError:
        return "unreachable"
    return _tcp_probe(host, port)


@router.get("/health")
def health(
    probe: bool = Query(
        default=False,
        description="When true, performs non-blocking 1s probes against configured dependencies.",
    ),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    """Non-destructive health endpoint for Docker/orchestration liveness."""
    probe_statuses: dict[str, str] = {
        "neo4j": "configured",
        "ollama": "configured",
        "kafka": "configured",
        "core_api": "configured",
    }
    if probe:
        probe_tasks: dict[str, tuple[Callable[[str], str], str]] = {
            "neo4j": (_probe_neo4j, settings.neo4j_uri),
            "ollama": (_http_probe, f"{settings.ollama_base_url.rstrip('/')}/api/tags"),
            "kafka": (_probe_kafka, settings.kafka_bootstrap_servers),
            "core_api": (
                _http_probe,
                f"{settings.core_api_internal_url.rstrip('/')}/api/v1/health",
            ),
        }
        executor = ThreadPoolExecutor(max_workers=4)
        futures = {
            name: executor.submit(fn, arg)
            for name, (fn, arg) in probe_tasks.items()
        }
        try:
            done, _ = wait(futures.values(), timeout=PROBE_WAIT_TIMEOUT_SECONDS)
            for name, future in futures.items():
                if future in done:
                    try:
                        probe_statuses[name] = future.result()
                    except Exception:
                        probe_statuses[name] = "unreachable"
                else:
                    probe_statuses[name] = "unreachable"
        finally:
            executor.shutdown(wait=False, cancel_futures=True)

    dependencies: dict[str, dict[str, Any]] = {
        "neo4j": {
            "configured": bool(settings.neo4j_uri),
            "target": settings.neo4j_uri,
            "status": probe_statuses["neo4j"],
        },
        "ollama": {
            "configured": bool(settings.ollama_base_url),
            "target": settings.ollama_base_url,
            "model": settings.ollama_model,
            "status": probe_statuses["ollama"],
        },
        "kafka": {
            "configured": bool(settings.kafka_bootstrap_servers),
            "target": settings.kafka_bootstrap_servers,
            "status": probe_statuses["kafka"],
        },
        "core_api": {
            "configured": bool(settings.core_api_internal_url),
            "target": settings.core_api_internal_url,
            "status": probe_statuses["core_api"],
        },
    }

    return {
        "status": "UP",
        "service": settings.service_name,
        "version": settings.service_version,
        "environment": settings.environment,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "config_valid": True,
        "graph_backend": settings.graph_backend,
        "dependencies": dependencies,
    }


@router.get(
    "/internal/v1/status",
    dependencies=[Depends(verify_internal_token)],
)
def internal_status(
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    """Authenticated internal readiness & capability discovery endpoint."""
    return {
        "status": "READY",
        "service": settings.service_name,
        "version": settings.service_version,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "graph_backend": settings.graph_backend,
        "capabilities": {
            "detection": "stub_m1",
            "graph": "stub_m1",
            "simulation": "stub_m1",
            "assistant": "stub_m1",
        },
        "endpoints": ["/internal/v1/status"],
    }
