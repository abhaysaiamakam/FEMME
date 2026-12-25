# M2.6 OpenAPI contract & idempotency — acceptance record

Milestone: M2.6 (P2). Plan: [M2.6-PLAN](M2.6-PLAN.md), owner decisions T1–T4, P1 and P2 (2026-12-05).

Evidence trail:
- the [milestone tracker](../roadmap/MILESTONE-TRACKER.md);
- the [task log](README.md);
- the [risk register](RISKS-AND-DEBT.md);
- the [decision log](DECISIONS.md).

Code at acceptance: commits `4afd9f4` (code and tests) and `41f5548` (records) on `feat/m0.4-m2.2-foundation`.

## 1. Owner decision: acceptance (2026-12-05)

**Decision (owner, 2026-12-05):** "Accept M2.6, ADR-054 and ADR-055."

| Item | Status before | Status now |
|---|---|---|
| ADR-054 Idempotency keys on health-record creates | Proposed | **Accepted** |
| ADR-055 OpenAPI contract and typed response mappers | Proposed | **Accepted** |
| M2.6 OpenAPI contract & idempotency | Tested | **Accepted** |
| NFR-005, OPS-002 | TS | **AC** |

No other requirement, milestone, phase or risk status changed. TD-66, TD-67 and TD-68 stay open as recorded (§4); the decision did not accept them as deferred risks.

## 2. Acceptance evidence

| Requirement | Criterion | Evidence | Result |
|---|---|---|---|
| NFR-005 | Contract tests between NestJS and Python; OpenAPI diff check in CI | OpenAPI generated from the build (`docs/api/openapi.json`, `openapi-staff.json`). The diff check `npm run openapi:check` runs in the local verification and in the CI workflow; GitHub Actions has never run, which is owner exception P1. Shared `contracts/intelligence/` with a backend spec (9) and a Python test (5), including `ocrConfidence` null, numeric, missing and out of range. Mutations MO1 and MC1–MC3 caught | Met (CI under exception P1) |
| OPS-002 | Idempotency keys on create endpoints used by offline/mobile; job handlers idempotent | `Idempotency-Key` on the 17 health-record creates (T2, ADR-054). e2e `idempotency` (32) covers replay on every endpoint, mismatch, concurrency, expired-key reuse (sequential and concurrent), edit, deletion, scope, a commit-time failure and stored content. Job handlers are idempotent per `outbox-reliability` and `worker-chaos` (M0.5). Mutations MI1–MI8 caught | Met |

**TD-39 (ADR-055).** Typed per-row mappers inside each module replace the app-wide interceptor. The proof has four parts:
- a full-suite inventory of the 80 routes that return provenance-bearing objects;
- every health route exercised;
- a permanent e2e guard against the reference rules;
- unit equivalence tests.

Mutations MR1–MR3 and MT1–MT6 were caught. The acceptance review found the first form short of T4, and the owner chose to complete it before Tested.

**Final verification** (2026-12-05 16:45–16:48Z, every step exit 0):

| Check | Result |
|---|---|
| Unit | 768/768 |
| e2e | 820/820 across 57 files |
| `tsc` | clean |
| Build | OK |
| OpenAPI check | up to date |
| oxlint | 0 errors / 11 warnings |
| Guarded schema diff (femme_test) | empty |
| ruff / pytest | clean / 70/70 |
| `trace.py --check` | passes |
| gitleaks | clean |
| Staff accounts left | 0 |

Only `femme_test` was migrated.

## 3. Standard exit gate

1. **Requirements:** NFR-005 and OPS-002 meet their criteria (§2).
2. **CI:** the local equivalent of every CI step is green. The new OpenAPI step is in the workflow, but GitHub Actions has never run (M0.3, exception P1).
3. **FND-040:** `IdempotencyRecord` holds no health record (hashes and the created record's ID). It is classified NON_HEALTH in the record registry, deleted with the account, and expires after 24 hours; the periodic purge is TD-68 (M2.7).
4. **Security and privacy review:**
   - idempotency keys are scoped per user and route, and stored hashed;
   - no request or response body is stored;
   - a replay re-reads the record through the authorised read path and never recreates a deleted one;
   - the published documents contain no examples with data, and the internal intelligence API is not published;
   - the new dependency left the production audit unchanged (R-20), and the `@scarf/scarf` install script stays disallowed.
5. **Records:** traceability, risks, decisions and the tracker are updated (§5).

## 4. Carried open

| Item | Status |
|---|---|
| TD-66 | OpenAPI response schemas list no fields; response classes are needed before client generation (M4.1) |
| TD-67 | The Python schema marks `pages[].ocrConfidence` optional; the backend requires it. No runtime effect today, and both sides are pinned by tests (M5.3) |
| TD-68 | Expired idempotency claims are purged per user and with the account only; a periodic purge belongs to the retention registry (M2.7) |
| TD-65 | Flaky cursor test; the fix is on the unmerged branch `claude/vigilant-kalam-1b50ec` |
| TD-59 | API versioning, out of M2.6 scope |
| R-20 / R-32 | As accepted at M1.5 |

## 5. Records changed for this acceptance

- this record;
- `DECISIONS.md`: ADR-054 and ADR-055 Accepted, history kept;
- product tables 00 and 18: NFR-005 and OPS-002 TS → AC;
- `TRACEABILITY.md`: regenerated;
- `MILESTONE-TRACKER.md`: M2.6 Accepted;
- `M2.6-PLAN.md`: status;
- the task log.

**Not committed:** committing needs a separate owner approval.
