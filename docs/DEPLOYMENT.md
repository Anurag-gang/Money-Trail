# MONEY TRAIL — Deployment Guide

## Docker Compose Profiles
`docker-compose.yml` defines 4 profiles (all active by default in `.env.example`):
- `core`: `postgres`, `redis`, `kafka`, `core-api`, `web`
- `intelligence`: `neo4j`, `intelligence-api`
- `observability`: `otel-collector`, `prometheus`, `grafana`, `sonarqube`
- `ai`: `ollama`, `ollama-init`

## Production Deployment Checklist
1. Generate strong unique values for `JWT_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `NEO4J_AUTH`, and `INTERNAL_SERVICE_TOKEN`.
2. Set `SEED_DEMO_USERS=false` in production environments.
3. Configure `CORS_ALLOWED_ORIGINS` to your exact HTTPS origin(s).
4. Configure `RATE_LIMIT_TRUSTED_PROXIES` if deploying behind a reverse proxy or ingress controller.
5. Run `docker compose up -d --build` and verify `/api/v1/health`, `/api/health`, `/metrics`, and `/actuator/prometheus`.
