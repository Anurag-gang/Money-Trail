"""Tests for Intelligence API metrics, graph projection, ML training, and AI chat."""

from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import create_app


def _auth_headers() -> dict[str, str]:
    settings = get_settings()
    return {"X-Internal-Token": settings.internal_service_token}


def test_metrics_endpoint_exposes_prometheus_text() -> None:
    client = TestClient(create_app())
    resp = client.get("/metrics")
    assert resp.status_code == 200
    assert "moneytrail_intelligence_http_requests_total" in resp.text


def test_graph_project_uses_networkx_fallback() -> None:
    client = TestClient(create_app())
    resp = client.post(
        "/internal/v1/graph/project",
        headers=_auth_headers(),
        json={
            "senderAccountNumber": "ACCT-TEST-1",
            "receiverAccountNumber": "ACCT-TEST-2",
            "amount": 5000.0,
            "isSynthetic": True,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "projected"
    assert data["nodeCount"] >= 2
    assert data["edgeCount"] >= 1


def test_detection_train_returns_anti_leakage_split_metrics() -> None:
    client = TestClient(create_app())
    resp = client.post(
        "/internal/v1/detection/train",
        headers=_auth_headers(),
        json={"samples": []},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["modelType"] == "HYBRID"
    assert data["splitMetadata"]["splitStrategy"] == "chronological_entity_grouped"
    assert "precision" in data["metrics"]
    assert "recall" in data["metrics"]
    assert "f1" in data["metrics"]


def test_assistant_chat_returns_grounded_response() -> None:
    client = TestClient(create_app())
    resp = client.post(
        "/internal/v1/assistant/chat",
        headers=_auth_headers(),
        json={"message": "Summarize ACCT-1", "context": {"account": "ACCT-1"}},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["grounded"] is True
    assert "ACCT-1" in data["reply"]
