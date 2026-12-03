"""MONEY TRAIL Intelligence API — FastAPI Application Entrypoint."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import logging
import time
from typing import Any

from fastapi import FastAPI, Request, Response, status
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest

from app.config import get_settings
from app.routers import health, intelligence

logger = logging.getLogger("moneytrail.intelligence")

REQUEST_COUNT = Counter(
    "moneytrail_intelligence_http_requests_total",
    "Total HTTP requests handled by Intelligence API",
    ["method", "path", "status"],
)
REQUEST_LATENCY = Histogram(
    "moneytrail_intelligence_http_request_duration_seconds",
    "HTTP request latency in seconds",
    ["method", "path"],
)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Validate configuration on startup."""
    settings = get_settings()
    logging.basicConfig(level=getattr(logging, settings.log_level.upper(), logging.INFO))
    logger.info(
        "Starting %s v%s (%s, graph_backend=%s)",
        settings.service_name,
        settings.service_version,
        settings.environment,
        settings.graph_backend,
    )
    yield


def create_app() -> FastAPI:
    """Create and configure the FastAPI application instance."""
    settings = get_settings()
    application = FastAPI(
        title="MONEY TRAIL Intelligence API",
        version=settings.service_version,
        docs_url="/docs",
        redoc_url=None,
        lifespan=lifespan,
    )

    @application.middleware("http")
    async def prometheus_middleware(request: Request, call_next: Any) -> Response:  # type: ignore[name-defined]
        start = time.perf_counter()
        response = await call_next(request)
        elapsed = time.perf_counter() - start
        path = request.url.path
        REQUEST_COUNT.labels(request.method, path, str(response.status_code)).inc()
        REQUEST_LATENCY.labels(request.method, path).observe(elapsed)
        return response

    @application.get("/metrics", include_in_schema=False)
    def metrics() -> Response:
        return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(
        request: Request, exc: Exception
    ) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path, exc_info=exc)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            media_type="application/problem+json",
            content={
                "type": "about:blank",
                "title": "Internal Server Error",
                "status": status.HTTP_500_INTERNAL_SERVER_ERROR,
                "detail": "An unexpected error occurred.",
                "instance": str(request.url.path),
            },
        )

    application.include_router(health.router)
    application.include_router(intelligence.router)
    return application


app = create_app()
