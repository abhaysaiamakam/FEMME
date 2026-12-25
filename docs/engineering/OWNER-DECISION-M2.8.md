# M2.8 Partial dates on the remaining record types (headless backend half): acceptance record

**Decided by the owner on 2026-12-07.** No commit, push, merge or deployment has been made; the development database was not touched.

Milestone: M2.8 (P2). Plan: [M2.8-PLAN](M2.8-PLAN.md) (frozen 2026-12-07; D6 amended). Stage records [A](M2.8-STAGE-A.md), [B](M2.8-STAGE-B.md), [C](M2.8-STAGE-C.md), [D](M2.8-STAGE-D.md), [E](M2.8-STAGE-E.md). Design: [ADR-066](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`. Code-tree fingerprint (SHA-256 over `backend`, `intelligence`, `contracts`, `.github`), identical to the one verified in stage E: `4db927a30684970e0224c0ae77663aa84d61bd6b8679c71dffe77bf2e7e5dbc2`.

## 1. Owner decision (2026-12-07)
**"Yes, accept M2.8."** The stage E request put three questions; this answers the first (accept M2.8 and ADR-066, with HDF-029 to AC). It does **not** choose between options (a) and (b) for HDF-017 and HDF-003, and does not decide TD-86, so those are left exactly as they were.

## 2. Status changes
| Item | Before | Now |
|---|---|---|
| M2.8 | Planned | **Accepted** |
| ADR-066 | Proposed | **Accepted** |
| HDF-029 | PL (held at M2.3) | **AC**, with the exclusions below |
| HDF-017 | PL | PL (open) |
| HDF-003 | IP | IP (open) |
| M10.1 | blocked by M2.8 | **unblocked** (M2.3 and M2.8 Accepted); still Planned |

**Exclusions recorded on HDF-029:** `Medication.strength` stays free text (D8); dose logs, reminder schedules and the observation clock time stay exact instants (D4); cycle and observation days are calendar days by design (ADR-009); server-written timestamps are not recalled dates.

## 3. Left open for the owner
- **HDF-017 and HDF-003.** (a) accept, reading a bare `null` on conditions, allergies, pregnancies, contraception and menarche as explicit enough, and an absent laboratory unit as "none reported"; or (b, recommended) a small follow-up that gives those types the `NOT_CAPTURED` reading (additive, no migration) and states how a unit-less result is classed. Both requirements remain assigned to M2.8, which is now Accepted: **if (b), they need a milestone.**
- **TD-86:** a legacy date-time without an offset is read in the server's local time. Refuse it (changes accepted behaviour) or fix servers to UTC at deployment.
- Not decided by this acceptance and unchanged: DD-022b, DD-016, DD-055, DD-047, R-08, R-38, R-39, R-40, R-41, TD-80 (rotate the old token in `backend/.env`), TD-82, TD-85, TD-87, TD-88, the legacy constant in `policy.py` (M3.5), and the commit plan for all uncommitted work.

## 4. Evidence
Full verification 2026-12-07 (09:40 to 09:45Z), every step exit 0: backend unit 1280/1280; end-to-end 1287/1287 (85 files); Python 1124/1124; tsc; build; OpenAPI up to date; lint at the 11-warning baseline; schema diff against `femme_test` empty; ruff; trace 985 requirements, 0 problems; gitleaks clean. Probe, mutation checks and migration timings: [M2.8-STAGE-E](M2.8-STAGE-E.md).
