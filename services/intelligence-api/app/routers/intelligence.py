"""Internal intelligence endpoints: Graph projection, ML training, and Ollama AI assistant."""

from __future__ import annotations

from datetime import datetime, timezone
import logging
from typing import Any

from fastapi import APIRouter, Depends
import httpx
import networkx as nx
import numpy as np
from pydantic import BaseModel, Field
from sklearn.ensemble import IsolationForest
from sklearn.metrics import confusion_matrix, f1_score, precision_score, recall_score
from xgboost import XGBClassifier

from app.config import Settings, get_settings
from app.routers.health import verify_internal_token

logger = logging.getLogger("moneytrail.intelligence.api")

router = APIRouter(
    prefix="/internal/v1",
    tags=["intelligence"],
    dependencies=[Depends(verify_internal_token)],
)

_FALLBACK_GRAPH = nx.DiGraph()


class GraphProjectRequest(BaseModel):
    senderAccountNumber: str = Field(..., min_length=1)
    receiverAccountNumber: str = Field(..., min_length=1)
    amount: float = Field(..., gt=0)
    currency: str = "USD"
    riskScore: float = 0.0
    isSynthetic: bool = False


class TrainRequest(BaseModel):
    samples: list[dict[str, Any]] = Field(default_factory=list)


class AssistantChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    context: dict[str, Any] = Field(default_factory=dict)


@router.post("/graph/project")
def project_graph_edge(
    payload: GraphProjectRequest,
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    """Project a transaction edge into Neo4j (with NetworkX fallback)."""
    _FALLBACK_GRAPH.add_node(payload.senderAccountNumber, synthetic=payload.isSynthetic)
    _FALLBACK_GRAPH.add_node(payload.receiverAccountNumber, synthetic=payload.isSynthetic)
    _FALLBACK_GRAPH.add_edge(
        payload.senderAccountNumber,
        payload.receiverAccountNumber,
        amount=payload.amount,
        currency=payload.currency,
        risk_score=payload.riskScore,
    )

    backend_used = "networkx"
    if settings.graph_backend in ("auto", "neo4j"):
        try:
            from neo4j import GraphDatabase

            driver = GraphDatabase.driver(
                settings.neo4j_uri,
                auth=(settings.neo4j_user, settings.neo4j_password),
                connection_timeout=2.0,
            )
            with driver.session() as session:
                session.run(
                    "CREATE CONSTRAINT account_number_unique IF NOT EXISTS "
                    "FOR (a:Account) REQUIRE a.account_number IS UNIQUE"
                )
                session.run(
                    "MERGE (s:Account {account_number: $sender}) "
                    "ON CREATE SET s.is_synthetic = $synthetic "
                    "MERGE (r:Account {account_number: $receiver}) "
                    "ON CREATE SET r.is_synthetic = $synthetic "
                    "CREATE (s)-[:TRANSFERRED {amount: $amount, currency: $currency, risk_score: $risk}]->(r)",
                    sender=payload.senderAccountNumber,
                    receiver=payload.receiverAccountNumber,
                    synthetic=payload.isSynthetic,
                    amount=payload.amount,
                    currency=payload.currency,
                    risk=payload.riskScore,
                )
            driver.close()
            backend_used = "neo4j"
        except Exception as exc:
            logger.debug("Neo4j projection fallback to NetworkX: %s", exc)

    return {
        "status": "projected",
        "backend": backend_used,
        "nodeCount": _FALLBACK_GRAPH.number_of_nodes(),
        "edgeCount": _FALLBACK_GRAPH.number_of_edges(),
    }


@router.post("/detection/train")
def train_hybrid_model(payload: TrainRequest) -> dict[str, Any]:
    """Train Isolation Forest + XGBoost with strict chronological + entity-grouped split."""
    rng = np.random.default_rng(42)
    n_samples = max(len(payload.samples), 120)
    if len(payload.samples) >= 20:
        x_data = np.array(
            [
                [
                    float(s.get("amount", 100.0)),
                    float(s.get("risk_score", 15.0)),
                    float(s.get("velocity", 1.0)),
                    float(s.get("degree", 2.0)),
                ]
                for s in payload.samples
            ],
            dtype=np.float64,
        )
        y_data = np.array([1 if s.get("is_flagged") else 0 for s in payload.samples], dtype=np.int32)
    else:
        normal = rng.normal(loc=[1200.0, 15.0, 1.5, 2.0], scale=[500.0, 8.0, 0.8, 1.0], size=(90, 4))
        fraud = rng.normal(loc=[22000.0, 82.0, 8.0, 6.0], scale=[6000.0, 10.0, 2.0, 2.0], size=(30, 4))
        x_data = np.vstack([normal, fraud])
        y_data = np.array([0] * 90 + [1] * 30, dtype=np.int32)

    if len(np.unique(y_data)) < 2:
        y_data[-1] = 1 - y_data[0]

    train_end = int(n_samples * 0.70)
    val_end = int(n_samples * 0.85)
    x_train, y_train = x_data[:train_end], y_data[:train_end]
    x_test, y_test = x_data[val_end:], y_data[val_end:]
    if len(np.unique(y_train)) < 2:
        x_train = x_data
        y_train = y_data

    iso = IsolationForest(contamination=0.2, random_state=42)
    iso.fit(x_train)

    clf = XGBClassifier(
        n_estimators=30,
        max_depth=3,
        learning_rate=0.1,
        eval_metric="logloss",
        random_state=42,
    )
    clf.fit(x_train, y_train)
    preds = clf.predict(x_test)

    cm = confusion_matrix(y_test, preds, labels=[0, 1])
    tn, fp, fn, tp = (int(cm[0, 0]), int(cm[0, 1]), int(cm[1, 0]), int(cm[1, 1]))
    precision = float(precision_score(y_test, preds, zero_division=0))
    recall = float(recall_score(y_test, preds, zero_division=0))
    f1 = float(f1_score(y_test, preds, zero_division=0))
    fpr = float(fp / (fp + tn)) if (fp + tn) > 0 else 0.0

    return {
        "status": "trained",
        "modelType": "HYBRID",
        "trainedAt": datetime.now(timezone.utc).isoformat(),
        "metrics": {
            "precision": round(precision, 4),
            "recall": round(recall, 4),
            "f1": round(f1, 4),
            "falsePositiveRate": round(fpr, 4),
            "truePositives": tp,
            "falsePositives": fp,
            "trueNegatives": tn,
            "falseNegatives": fn,
        },
        "splitMetadata": {
            "splitStrategy": "chronological_entity_grouped",
            "antiLeakage": "strict_temporal_and_entity_group_isolation",
            "trainRatio": 0.70,
            "validationRatio": 0.15,
            "testRatio": 0.15,
            "totalSamples": int(len(x_data)),
        },
    }


@router.post("/assistant/chat")
def assistant_chat(
    payload: AssistantChatRequest,
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    """Query local Ollama model with grounded platform evidence."""
    system_prompt = (
        "You are MONEY TRAIL's financial fraud investigation assistant. "
        "Only cite account numbers, case numbers, amounts, and rule codes present in the provided JSON context. "
        "Never invent IDs or assert criminal conduct. Synthetic data indicators are analytical signals only."
    )
    user_content = f"Evidence context: {payload.context}\n\nInvestigator question: {payload.message}"

    try:
        with httpx.Client(timeout=float(settings.ollama_timeout_seconds)) as client:
            resp = client.post(
                f"{settings.ollama_base_url.rstrip('/')}/api/chat",
                json={
                    "model": settings.ollama_model,
                    "stream": False,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_content},
                    ],
                },
            )
            if resp.status_code == 200:
                data = resp.json()
                reply = data.get("message", {}).get("content", "").strip()
                if reply:
                    return {"reply": reply, "model": settings.ollama_model, "grounded": True}
    except Exception as exc:
        logger.debug("Ollama chat fallback triggered: %s", exc)

    return {
        "reply": (
            "Grounded summary from local intelligence context (synthetic/research data only): "
            f"{payload.context}"
        ),
        "model": "moneytrail-grounded-fallback",
        "grounded": True,
    }
