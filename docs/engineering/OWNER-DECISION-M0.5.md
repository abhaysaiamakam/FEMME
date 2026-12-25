# M0.5 Operational baseline — acceptance record

Milestone: M0.5 (P0). Plan: [M0.5-COMPLETION-PLAN](M0.5-COMPLETION-PLAN.md), approved 2026-12-05 with D1–D3, the D1 extension and D4 = A.
Evidence trail:
- [milestone tracker](../roadmap/MILESTONE-TRACKER.md): the first delivery (2026-12-04) and its completion (W1–W3);
- [task log](README.md);
- [risk register](RISKS-AND-DEBT.md);
- [decision log](DECISIONS.md).

Code at acceptance: commits `47d181d` (code and tests) and `e6518cf` (records) on `feat/m0.4-m2.2-foundation`.

## 1. Owner decision: acceptance (2026-12-05)

**Decision (owner, 2026-12-05):** "Accept M0.5". The owner gave this in reply to the acceptance brief, which asked whether to accept M0.5 on its terms. The terms recorded here are the brief's:

| Item | Status before | Status now |
|---|---|---|
| ADR-020 Observability without new dependencies | Proposed | **Accepted** |
| ADR-021 API error envelope | Proposed | **Accepted** |
| ADR-022 Liveness separate from readiness | Proposed | **Accepted** |
| ADR-023 Keep the specialised document outbox; generic outbox deferred to M7.1 | Proposed | **Accepted** |
| M0.5 Operational baseline | Tested | **Accepted** |
| OPS-001, NFR-002, OPS-003, OPS-005 | TS | **AC** |
| TD-64 (dead-letter residual window) | Open | **Accepted as an explicitly deferred risk** (M6.5, plan D4 B) |
| TD-07, TD-21, TD-22, TD-23, R-15 | Open | Open (carried, not blocking) |

Terms that change no status:
- **D1 exceptions:** the access-denial audit and the two brute-force attempt counters stay recorded in the completion plan (§2, §6, appendix) and in the conformance test's allow-list. No new ADR.
- **M0.3:** stays Implemented with its open items unchanged. R-20 and R-32 stay as accepted at M1.5.
- **TD-65:** the flaky cursor test is fixed on branch `claude/vigilant-kalam-1b50ec`, which is not merged. The merge is a separate decision.

No other requirement, milestone or phase status changed.

## 2. Acceptance evidence

| Requirement | Criterion | Evidence | Result |
|---|---|---|---|
| OPS-001 | Consistent error model; transactions on every multi-write; no partial writes (tests) | Error envelope: global filter, unit and e2e (2026-12-04). Conformance test (76 multi-write methods, no violations; plan appendix). Failure-injection e2e `transaction-atomicity` (6 classes) and the `staff-auth` invitation cases. Defect TD-62 found and fixed. Mutations TA1–TA6 and SA1–SA3 caught | Met |
| NFR-002 | Outbox/idempotency tests; chaos test killing worker mid-job | Outbox atomicity, retry, lease recovery and duplicate delivery (`outbox-reliability`). e2e `worker-chaos`: the real processor in a child process killed with SIGKILL and recovered by a second worker (one result, no duplicates); a redelivery after commit is skipped. TD-24 closed. Mutations MW2a and MW2b caught | Met |
| OPS-003 | Retries with backoff, dead-letter, resumable jobs | Outbox backoff and terminal state; job options pinned (5 attempts, exponential backoff, failed jobs retained). Dead-letter (D2) for exhausted attempts and stalled-out jobs: the job is retained, the extraction and document are FAILED, one audit event is written. Defect TD-63 found and fixed (D4 A). Resumable jobs through stall recovery. Mutations MA1–MA4 caught | Met, with TD-64 deferred |
| OPS-005 | Health checks | `/health/live` and `/health/ready` (unit and e2e); a real Redis outage gave 503 within 2 s and recovered (2026-12-04) | Met |

**Final verification** (2026-12-05 15:02–15:05Z, every step exit 0; no source or test file changed afterwards):

| Check | Result |
|---|---|
| Unit | 752/752 |
| e2e | 785/785 across 55 files |
| `tsc` | clean |
| Build | OK |
| oxlint | 0 errors / 11 warnings (TD-13 baseline) |
| Guarded schema diff (femme_test) | empty |
| ruff / pytest | clean / 65/65 |
| `trace.py --check` | passes |
| gitleaks (changed files) | clean |
| Staff accounts left | 0 |

The first run of the same verification had one e2e failure, the flaky cursor test (TD-65). It is unrelated to M0.5 and passed on the re-run.

## 3. Standard exit gate

1. **Requirements:** all four meet their acceptance criteria (§2).
2. **CI:** the local equivalent of every CI step is green. GitHub Actions has never run (the M0.3 caveat, carried as at M1.5).
3. **FND-040:** M0.5 adds no record type. Its only schema change is the additive, nullable `correlationId` on the outbox (2026-12-04).
4. **Security and privacy review:**
   - Logs pass through central redaction. On a live server, no token, health text or email appeared in 144 log lines, and disabling redaction fails 14 tests.
   - Error bodies never quote request content; unknown errors are generic.
   - Readiness exposes only up or down.
   - The dead-letter handler logs the extraction ID only, never error text, and its audit events carry no content.
   - The new CLI re-issue refuses unlisted operators and audits each refusal. It refuses every ineligible case, an unknown address included, with the same message.
   - Test harnesses use `femme_test` and an isolated queue prefix only.
5. **Records:** traceability, risks, decisions and the tracker are updated (§5).

## 4. Carried open, not blocking acceptance

| Item | Status |
|---|---|
| TD-64 | Accepted as an explicitly deferred risk. It is a narrow window: if the worker dies after moving a job to the failed set but before its handler commits, the extraction stays PROCESSING, and only a manual database repair recovers it. Fix: a periodic sweep (D4 B) with queue metrics, M6.5 |
| TD-07 | Outbox dispatcher inside the API process (P2) |
| TD-21 | FastAPI does not log request IDs (P3 / M6.5) |
| TD-22 | Generic outbox (M7.1, ADR-023) |
| TD-23 | Readiness `queue` reflects worker liveness only (M6.5) |
| R-15 | No metrics or alerting on failed extractions (M6.5) |
| R-23 | Rate limiting fails open while Redis is down (accepted, by design) |
| R-20 / R-32 | As accepted at M1.5 |
| TD-13 | 11 pre-existing lint warnings |
| TD-65 | Flaky cursor test; fix on an unmerged branch |

## 5. Records changed for this acceptance

- this record;
- `DECISIONS.md`: ADR-020 to ADR-023 Accepted, history kept;
- product tables 00 and 18: four requirements TS → AC;
- `TRACEABILITY.md`: regenerated;
- `MILESTONE-TRACKER.md`: M0.5 Accepted;
- `RISKS-AND-DEBT.md`: TD-64 accepted as deferred;
- `M0.5-COMPLETION-PLAN.md`: status;
- the task log.

**Not committed:** committing needs a separate owner approval.
