"""Tests for health, internal token authentication, error handling, and settings."""

import threading
import time

from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest

from app.config import Settings, get_settings
from app.main import create_app
from app.routers import health as health_router


@pytest.fixture
def isolated_client(monkeypatch: pytest.MonkeyPatch):
    """Provide a TestClient backed by deterministic isolated Settings."""
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "test-internal-service-token-1234")
    monkeypatch.setenv("GRAPH_BACKEND", "auto")
    get_settings.cache_clear()
    app = create_app()
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client
    get_settings.cache_clear()


def test_health_returns_200_non_destructive(isolated_client: TestClient) -> None:
    response = isolated_client.get("/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "UP"
    assert payload["service"] == "intelligence-api"
    assert payload["config_valid"] is True
    assert payload["graph_backend"] in {"auto", "neo4j", "networkx"}
    assert "timestamp" in payload
    assert set(payload["dependencies"].keys()) == {"neo4j", "ollama", "kafka", "core_api"}
    for dep in payload["dependencies"].values():
        assert dep["status"] == "configured"


def test_health_probe_never_returns_500_when_dependencies_unreachable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "test-internal-service-token-1234")
    monkeypatch.setenv("NEO4J_URI", "bolt://127.0.0.1:59991")
    monkeypatch.setenv("KAFKA_BOOTSTRAP_SERVERS", "127.0.0.1:59992")
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://127.0.0.1:59993")
    monkeypatch.setenv("CORE_API_INTERNAL_URL", "http://127.0.0.1:59994")
    get_settings.cache_clear()
    app = create_app()
    with TestClient(app) as client:
        response = client.get("/health?probe=true")
    get_settings.cache_clear()

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "UP"
    for dep in payload["dependencies"].values():
        assert dep["status"] == "unreachable"


def test_internal_status_missing_token_returns_401(isolated_client: TestClient) -> None:
    response = isolated_client.get("/internal/v1/status")
    assert response.status_code == 401
    assert response.json()["detail"] == "Missing X-Internal-Token header"


def test_internal_status_invalid_token_returns_403(isolated_client: TestClient) -> None:
    response = isolated_client.get(
        "/internal/v1/status",
        headers={"X-Internal-Token": "wrong-token-value"},
    )
    assert response.status_code == 403
    assert response.json()["detail"] == "Invalid X-Internal-Token header"


def test_internal_status_valid_token_returns_200(isolated_client: TestClient) -> None:
    response = isolated_client.get(
        "/internal/v1/status",
        headers={"X-Internal-Token": "test-internal-service-token-1234"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "READY"
    assert payload["service"] == "intelligence-api"
    assert payload["capabilities"] == {
        "detection": "stub_m1",
        "graph": "stub_m1",
        "simulation": "stub_m1",
        "assistant": "stub_m1",
    }
    assert "/internal/v1/status" in payload["endpoints"]


def test_settings_validation() -> None:
    valid = Settings(_env_file=None, graph_backend="networkx")
    assert valid.graph_backend == "networkx"

    with pytest.raises(ValidationError):
        Settings(_env_file=None, graph_backend="invalid-backend")

    with pytest.raises(ValidationError):
        Settings(_env_file=None, internal_service_token="short")

    with pytest.raises(ValidationError):
        Settings(_env_file=None, internal_service_token="   ")


def test_unhandled_exception_returns_sanitized_problem_json(
    isolated_client: TestClient,
) -> None:
    @isolated_client.app.get("/_test_boom")
    def boom() -> None:
        raise RuntimeError("sensitive internal stack detail")

    response = isolated_client.get("/_test_boom")
    assert response.status_code == 500
    assert response.headers["content-type"].startswith("application/problem+json")
    body = response.json()
    assert body["title"] == "Internal Server Error"
    assert body["status"] == 500
    assert "sensitive internal stack detail" not in response.text


def test_health_probe_runs_dependency_probes_concurrently(
    isolated_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    barrier = threading.Barrier(4, timeout=1.0)

    def barrier_probe(_target: str) -> str:
        try:
            barrier.wait()
            return "up"
        except threading.BrokenBarrierError:
            return "unreachable"

    monkeypatch.setattr(health_router, "_probe_neo4j", barrier_probe)
    monkeypatch.setattr(health_router, "_probe_kafka", barrier_probe)
    monkeypatch.setattr(health_router, "_http_probe", barrier_probe)

    response = isolated_client.get("/health?probe=true")
    assert response.status_code == 200
    payload = response.json()
    for dep in payload["dependencies"].values():
        assert dep["status"] == "up"


def test_health_probe_bounds_slow_dependency_timeout(
    isolated_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    release_slow = threading.Event()
    monkeypatch.setattr(health_router, "PROBE_WAIT_TIMEOUT_SECONDS", 0.2)
    monkeypatch.setattr(
        health_router,
        "_probe_neo4j",
        lambda _target: "up" if release_slow.wait(timeout=2.0) else "unreachable",
    )
    monkeypatch.setattr(health_router, "_probe_kafka", lambda _target: "up")
    monkeypatch.setattr(health_router, "_http_probe", lambda _target: "up")

    started = time.monotonic()
    try:
        response = isolated_client.get("/health?probe=true")
    finally:
        release_slow.set()
    elapsed = time.monotonic() - started

    assert response.status_code == 200
    assert elapsed < 1.0
    deps = response.json()["dependencies"]
    assert deps["neo4j"]["status"] == "unreachable"
    assert deps["ollama"]["status"] == "up"
    assert deps["kafka"]["status"] == "up"
    assert deps["core_api"]["status"] == "up"
