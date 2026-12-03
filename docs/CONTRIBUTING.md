# Contributing to MONEY TRAIL

## Development Workflow
1. **Core API (`services/core-api`):** Java 21, Spring Boot 3.4. Run `./mvnw -B test` for unit tests and `./mvnw -B verify` with Postgres + Redis for integration tests.
2. **Intelligence API (`services/intelligence-api`):** Python 3.12, FastAPI. Run `pytest -v` before committing.
3. **Web Frontend (`apps/web`):** Next.js App Router, TypeScript, Tailwind CSS. Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`.
4. **E2E Suite (`e2e/`):** Playwright tests across Tiers 1–4. Run `npm run typecheck` and `npx playwright test`.

## Quality & Security Standards
- Keep all data synthetic or appropriately licensed public research data.
- Never hardcode secrets or dashboard statistics.
- Maintain RFC 7807 `ProblemDetail` error contracts and CSV-injection neutralization on all exports.
