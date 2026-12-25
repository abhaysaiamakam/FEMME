# 06 — Security, Clinical Governance, Observability, Deployment, Backup/DR and Scalability

Legend: **[V]** verified · **[P]** proposed · **[O]** open. Requirements: [17](../product/17-safety-governance-admin.md), [18](../product/18-security-privacy-operations.md). Risks: [RISKS-AND-DEBT.md](../engineering/RISKS-AND-DEBT.md).

## 20. Security architecture

| Control | State |
|---|---|
| Authentication | argon2id hashes; session-bound JWT; refresh rotation + reuse detection; logout and session management; enumeration-safe register/login [V M1.1]. Password reset, TOTP MFA with recovery codes, MFA sign-in challenge, step-up (`@RequireMfaStepUp()`), account lockdown [V M1.2; ADR-028, ADR-029]. Passkeys not offered for now (ADR-031); phone verification not offered (ADR-030). |
| Authorisation | Ownership + purpose + scope + consent in-transaction with row locks [V]. Consent policies: placeholder text never active or served in production; content immutable once active; decisions append-only and pinned to the exact text (database triggers) [V M1.3]. Policy administration via the staff API since M1.4; the CLI is emergency-only outside development/test [V M1.4, ADR-040]. Staff: separate identities and tokens (ADR-036), deny-by-default permission registry (ADR-037), record access only via break-glass grants in `AccessControlService.authorizeBreakGlass` — ordinary two-person or emergency self-initiated, time-limited, audited, independently reviewed (ADR-038) [V M1.4]. |
| Input validation | Whitelisting DTOs, Pydantic contracts, magic-byte file checks [V]. |
| Transport | TLS at the edge and between services in deployed environments [P]. Locally, services are bound to 127.0.0.1 [V]. |
| Data at rest | Managed Postgres encryption, encrypted object storage, encrypted backups, field-level encryption for designated sensitive fields (DD-049) [P]. |
| Keys | KMS-managed keys, envelope encryption, rotation runbook, access audit (SEC-022) [P]. |
| Secrets | `.env` git-ignored and `.env.example` files [V]; gitleaks full-history scan in CI [V]; managed secret store [P M6.5]. |
| Abuse | Redis-backed rate limiting: global per IP, auth routes per IP, login/resend/password-reset per account; 429 + Retry-After [V M1.1, M1.2]. Second-factor brute force: 5 attempts per sign-in challenge or reset link, 10 consecutive failures lock the account's second factor for 15 min [V M1.2]. Code-redemption lockouts, AI quotas [P]. |
| Headers | helmet (deny-all CSP, frame deny, no-referrer, CORP same-site, COEP require-corp, HSTS in production), a deny-all Permissions-Policy, `Cache-Control: no-store`, exact-origin CORS allow-list [V M1.1, M6.1]. The API listens on 127.0.0.1 unless `LISTEN_HOST` says otherwise [V M6.1]. |
| Supply chain | Lockfiles [V backend]; pinned Python deps + lock [V]; Dependabot and `pnpm audit`/`pip-audit` CI job [V defined]; SHA-pinned actions, hashed Python lock, SBOM [P] (TD-18, TD-19). |
| Audit | Every access decision and privileged action audited; staff actions carry `staffActorId`; audit search with one meta-audit row per search; append-only by trigger (ADR-039) [V M1.4]. Retention and pseudonymisation [O DD-056]. |
| Threat model | STRIDE-style model across the 12 threat classes in SEC-030: [THREAT-MODEL](../security/THREAT-MODEL.md), with every mitigation tied to a named test or an open risk, and an internal assessment in [FINDINGS](../security/FINDINGS.md) [V M6.1]. Independent test before real data: SEC-074 [P]. |
| Incident response | Runbooks, classification, DPDP notification templates, post-incident review [P M6.3]. |

### 20.1 Threat model item: account recovery is not an access path (IDN-077)

Recovery flows must never give anyone more access to health data than the account owner already had, and never access to other people's data that she was not personally re-verified for. Status as of M1.2 (2026-12-05):

| Threat | Control | Evidence |
|---|---|---|
| Mailbox takeover → password reset → account takeover | Reset tokens hashed, single-use, 30 min, newest-only; reset revokes every session. MFA-enrolled accounts also need a TOTP or recovery code (5 attempts per link) | e2e `password-reset`, `mfa` [V] |
| Mailbox takeover of a recipient (e.g. a clinician) → reading records others shared with her | Email-only reset starts a 24 h recovery hold; authorisation denies shared reads with `RECOVERY_HOLD`; her own records stay available | e2e `password-reset` (hold), unit `access-control` [V]. Residual: R-26 |
| Reset-link enumeration and timing | Identical 202 body for every address; SMTP not awaited; per-IP and per-address limits | e2e `password-reset`, `rate-limiting` [V] |
| Brute force of second factor during recovery or sign-in | Per-challenge and per-link attempt caps reserved atomically; per-account lock after 10 failures; replay protection on TOTP steps | e2e `mfa` (incl. 12 parallel guesses → 5 counted) [V] |
| Recovery moving records or widening access | Recovery flows touch only account-security state; ownership columns are never written | e2e `recovery-ownership`: ownership snapshot of every user/owner/recipient-linked row unchanged after email reset, MFA recovery, lost-device sign-in and lockdown (IDN-080) [V] |
| Recovery secrets in logs | Central redaction plus no secret ever passed to a logger | e2e `recovery-logging` over every flow at debug level [V] |
| Attacker persistence after compromise | Lockdown revokes sessions, challenges and reset links, suspends her outgoing shares, forces reset | e2e `account-lockdown` [V]. Residual: R-25 (attacker-enrolled factor) |
| Support-assisted recovery reading records | Staff support tools exist since M1.4 and show account and security state only, never health data; no staff route reads records, and break-glass reads are granted, time-limited and audited | e2e `staff-rbac`, `break-glass` [V]; IDN-073 (M6.3, DD-005) must prove it again when support-assisted recovery is built |
| Recovery granting access to dependents | Dependents do not exist | IDN-078 (M12.6) |

## 21. Clinical governance architecture [P]

```mermaid
flowchart LR
  AUTH["Author (content / rule / relationship)"] --> DRAFT["Draft (versioned)"]
  DRAFT --> REV["Clinical review<br/>reviewer · specialty · evidence sources"]
  REV -->|changes| DRAFT
  REV -->|approve| PUB["Published / ACTIVE version"]
  PUB --> SERVE["Served to users / used by rule engine & CXI"]
  PUB --> SCHED["Next review date → reminder"]
  SCHED --> REV
  PUB -->|retire| RET["Retired (kept for history)"]
  NEWV["New guidance"] --> IMPACT["Version-usage index: which findings/content used old version"] --> DRAFT
```

Registries (one admin console, separate tables):

- evidence sources (GOV-021);
- content items (GOV-010/022);
- rules and thresholds (GOV-030);
- analytical relationships (CXI-041);
- governance packs per condition/life stage (GOV-040);
- safety rules (SAF-001).

Services read published items by `id@version`. Writes require reviewer roles, and no AI service account has write permission.

## 22. Observability and operations

| Signal | Current | Target |
|---|---|---|
| Logs | Structured JSON logs (`JsonLogger`) with request IDs and central redaction [V M0.5]; Observe in production [V] | Log shipping, retention per DAT-031 [P M6.5] |
| Metrics | none | API latency/error rate, DB, queue depth/age/failures, storage, AI latency/availability/cost, integration/sync failures, intelligence monitors (stale findings, failed calculations, model versions) [P] |
| Traces | Observe (prod) [V] | Distributed tracing NestJS ↔ Python ↔ workers [P] |
| Health | `/health/live`, `/health/ready` (database, Redis, queue worker, storage required; intelligence non-gating), legacy `/health` [V M0.5]; FastAPI `/health` [V] | Probe wiring in deployment manifests [P M6.5] |
| Alerts | none | SLO-based alerts; on-call rota [P M6.5] |

## 23. Deployment architecture [P][O DD-053 cloud provider/region]

```mermaid
flowchart TB
  subgraph CI["CI/CD (GitHub Actions) — CI jobs defined [V], deploy stages [P]"]
    BUILD["typecheck · lint · unit · e2e (services) · pytest · scans · eval gates"] --> IMG["Container images (api, worker, intelligence, web)"]
    IMG --> STG["Staging deploy + migrations (expand) + smoke"]
    STG --> PRD["Production deploy (staged rollout) + migrations"]
  end
  subgraph Cloud["Managed cloud, India region (DPDP) [O]"]
    LB["TLS load balancer / WAF"] --> WEBS["Next.js web"]
    LB --> APIS["NestJS API (N replicas)"]
    APIS --> WRK["NestJS workers"]
    APIS & WRK --> PGM[("Managed PostgreSQL<br/>encrypted, PITR backups")]
    APIS & WRK --> RDM[("Managed Redis")]
    WRK --> INT["Python intelligence (private network)"]
    APIS & WRK --> OBJS[("Object storage + KMS")]
    APIS --> LLMP["LLM provider (egress allow-list) [O]"]
  end
  PRD --> Cloud
```

Environments: local (docker-compose [V]), CI (ephemeral services), staging (synthetic data only), production. Real user health data is allowed only after Gate G2 ([MASTER-ROADMAP](../roadmap/MASTER-ROADMAP.md)).

## 24. Backup and disaster recovery [P M6.2]

- Managed Postgres with point-in-time recovery and encrypted daily snapshots.
- Object storage versioning and cross-zone replication.
- Backup verification by automated restore into an isolated environment, at least monthly (OPS-042).
- Targets for beta (DD-051, owner 2026-12-12): **RPO 1 hour, RTO 8 hours**. Proposed for the M6.2 plan, not yet decided: a restore re-applies account deletions and consent withdrawals made after the restored point, from a record kept outside the restored database.
- Backup retention is aligned with the deletion promise (DAT-027).
- Runbooks and RACI (OPS-044).

## 25. Scalability and performance strategy

1. Keep the modular monolith and scale horizontally: stateless API replicas, separate worker deployment, and Python scaled independently.
2. Database: indexes per query (the timeline has dedicated indexes [V]), connection pooling, read replicas for analytics reads [P], partitioning `AuditEvent` by month (R-10) [P].
3. Async everything heavy (extraction, analysis, PDF, export, imports) [V pattern].
4. Cache only non-health or derived, deletable data. Never cache health responses at shared layers.
5. Performance targets (NFR-003, DD-012) are validated by load tests before launch (M20.1).
