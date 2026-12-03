# MONEY TRAIL — Security Architecture

## Authentication, Authorization & Session Hygiene
- **Stateless JWT + Redis Blacklist:** Tokens are signed with HMAC-SHA (`JWT_SECRET`, min 64 chars) and revoked on logout via Redis `SET NX EX`.
- **RBAC Enforcement:** Method-level `@PreAuthorize` guards separate `ADMIN` (rule updates, ML training, audit exports), `INVESTIGATOR` (ingestion, simulations, case lifecycle), and `ANALYST` (read-only intelligence, trace, assistant, reports).
- **Rate Limiting:** Bucket4j + Lettuce Redis distributed rate limiter using `ClientIpResolver` (socket peer by default; right-to-left `X-Forwarded-For` traversal only for configured trusted proxies).

## Input Validation & Injection Defenses
- **RFC 7807 `ProblemDetail`:** All 400, 401, 403, 404, 405, 409, 415, 429, and sanitized 500 errors return `application/problem+json` without stack traces.
- **CSV Injection Neutralization:** All CSV exports (`transactions` and `reports`) prefix cells starting with `=`, `+`, `-`, `@`, tab, CR, or leading whitespace followed by those characters with `'`.
- **Immutable Audit Trail:** `audit_logs` is protected by PostgreSQL triggers (`trg_audit_logs_no_update_delete`, `trg_audit_logs_no_truncate`).
- **Container Hardening:** Multi-stage Dockerfiles run as non-root users (`appuser` / `nextjs`) with bounded memory limits.
