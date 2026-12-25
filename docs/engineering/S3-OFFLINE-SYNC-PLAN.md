# M2.9 (S3) Offline sync, server half: implementation plan

Status: **APPROVED and frozen 2026-12-08** by the owner ("Approve D1–D10"), with a **30-day offline window** (D4, as recommended). Later changes only as owner-approved amendments. Nothing is built yet.

Scope from the approved [backend plan](../roadmap/BACKEND-INTELLIGENCE-AI-PLAN.md) (S3, wave W1, after M2.4): idempotent client operations, conflict detection, duplicate protection. **The client store, the pending queue and the screens stay mobile (M15.3).** Requirements: PLT-013, PLT-014, PLT-015.

Standing constraints: backend only; `femme_test` and scratch databases; synthetic data; no commit, push, merge or deploy without approval.

## 1. What exists today [V, read 2026-12-08]
| Need | Today | Gap for offline use |
|---|---|---|
| A retried **create** makes no second record | optional `Idempotency-Key` on the patient creates (M2.6) | **the key is forgotten after 24 hours**; a phone offline for two days would create duplicates |
| A retried **update** | none | if the answer is lost, the retry is reported as a conflict with her own change, or applied twice |
| A retried **delete** | none | the retry answers "not found" |
| No silent overwrite | `expectedRevision` on updates returns `409 REVISION_CONFLICT` | **it is optional**: without it the last write wins |
| No silent delete | nothing | a delete removes a record that was edited elsewhere meanwhile |
| Duplicate records | detection and her decision (M2.4) for periods, symptoms, measurements, lab results | other types have no detection |

Update routes share one function that runs inside the change's own transaction (`preparePatientRevision`, 20 services). Delete routes have no shared function.

## 2. Requirements and split (ADR-032)
| Requirement | Server half (new, this plan) | Stays in M15.3 |
|---|---|---|
| PLT-013 sync with client-generated IDs | **PLT-017:** a replayed create, update or delete changes nothing twice, for as long as the offline window | sending when connectivity returns |
| PLT-014 conflicts surfaced, no silent overwrite | **PLT-018:** an offline change on a record changed meanwhile is refused with a named conflict | showing it and letting her decide |
| PLT-015 protection against duplicates | **PLT-019:** = PLT-017 and the existing HDF-050 | |

## 3. Design (recommended)
**No batch endpoint.** The client replays its queue through the existing routes, one operation at a time, so validation, permissions, consent and audit are exactly those of a normal request.

**An offline replay declares itself** with one header, `Offline-Operation: <random id>`, plus when it was queued. With it:
- the operation id is remembered for the **offline window** (D4); the same id again returns the current state and changes nothing; the same id with a different request is refused;
- an **update or delete must say which revision it was based on**; without it the request is refused, and a stale one gets `409 REVISION_CONFLICT`;
- an operation queued longer ago than the window is refused (`SYNC_TOO_OLD`) so that an expired memory can never turn into a duplicate;
- a record deleted meanwhile is never recreated.

Without the header every route behaves **exactly as today**.

**Storage.** The existing idempotency table gains the operation kind and the resulting revision. It holds hashes and ids, never health content. It is removed with her account and by the retention purge.

**Conflict answer.** The existing error envelope is unchanged; the client reloads the record and shows both. A deleted record answers `404` for an update, success for a repeated delete.

**Not in this plan:** a "what changed since" feed for pulling server changes (needs deletion markers, which do not exist), merging of fields, and client-chosen record ids.

## 4. Stages
| Stage | Content |
|---|---|
| A | Migration with rollback; the operation ledger; creates with the long window |
| B | Updates and deletes: required base revision, replay, conflict |
| **Review gate** | You review conflict behaviour before it is documented for clients |
| C | Mutation checks, probes (lost answers, parallel replays, other users' ids), a replay test of a mixed offline queue, OpenAPI, full verification, ADR-073 Proposed, records, acceptance request |

**Changes to accepted work:** the idempotency service and table; the shared revision function; the delete methods of the supported types gain one check. Existing tests should not change.

## 5. Tests
Each supported type: replayed create, update and delete change nothing twice; two replays at once; stale and missing base revision; delete of an edited record; update of a deleted record; another user's operation id; the same id on another route or body; window edge; account deletion and purge remove the ledger; without the header, behaviour unchanged (the whole existing suite).

## 6. Owner decisions
| # | Decision | Recommendation |
|---|---|---|
| D1 | Make S3 a milestone of its own, **M2.9** (P2), and apply the splits of §2 (PLT-017 to PLT-019) | Approve: the tracker has no row for S3 today |
| D2 | No batch endpoint; replay through the existing routes | Approve. The architecture note sketches a batch endpoint; it can be added later without changing these rules |
| D3 | Supported types: periods, bleeding days, symptoms, sleep, mood and other check-ins, activity, food, hydration, journal, measurements (with blood pressure), medication doses, reproductive observations | Approve. Documents, conditions, medications and profile sections stay online-only for now. DD-043 (what the app offers offline) stays open |
| D4 | **Offline window:** how long an operation is remembered and accepted | **Your call.** I recommend **30 days** |
| D5 | **This changes a retention period you approved:** repeated-request markers are kept 24 hours (R8). Offline operations would be kept for the window; ordinary idempotency keys stay at 24 hours | Approve with D4. Still hashes and ids only; not legally reviewed (R-27) |
| D6 | Base revision required for offline updates and deletes; optional otherwise, as today | Approve. Requiring it everywhere would be a breaking change for clients |
| D7 | No automatic merging: a conflict is always hers to decide | Approve |
| D8 | No pull feed in this version | Approve; plan it with M15.3 |
| D9 | Creates that duplicate something entered elsewhere are not blocked; the existing duplicate detection offers them to her | Approve. Detection covers four types only |
| D10 | Renew the documented P0 exception, synthetic only; ADR-073 Proposed | Approve |

**The ones that matter:** D4 and D5 (how long), D3 (which entries), D2 (no batch).

## 7. Risks to carry
Client clocks are untrusted (the queued time only ever refuses, never allows more); a client that omits the header gets today's behaviour, including silent last-write-wins; no real mobile client exists to prove the contract (M15.3); R-08.
