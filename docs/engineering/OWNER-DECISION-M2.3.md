# M2.3 Standardisation and controlled vocabularies (headless backend half): acceptance record

**Decided by the owner on 2026-12-07.** No commit, push, merge or deployment has been made; the development database was not touched.

Milestone: M2.3 (P2). Plan: [M2.3-PLAN](M2.3-PLAN.md) (frozen 2026-12-06; amendment in its section 14). Stage records [A](M2.3-STAGE-A.md), [B](M2.3-STAGE-B.md), [C](M2.3-STAGE-C.md), [D](M2.3-STAGE-D.md), [E](M2.3-STAGE-E.md). Decision record for the design: [ADR-065](DECISIONS.md).

Code at acceptance: uncommitted on `feat/m0.4-m2.2-foundation`. Code-tree fingerprint (SHA-256 over `backend`, `intelligence`, `contracts`, `.github`): `a6509b81c1562ff02f4631de00978367d66cb7d9676acdc075a799cf12bc8a98`.

## 1. Owner decision (2026-12-07)
1. **TD-83 approved:** one global NUL-character refusal with a 4xx and tests covering every affected module; valid text unchanged; rejected requests write nothing.
2. **TD-84 approved:** the tampered-cursor test deterministically alters a decoded signature byte; no production change unless a genuine defect is found.
3. **HDF-029 held:** not to AC yet. Counts may be classified as dimensionless; an age is a duration with unit semantics; the distinction explicit and testable. HDF-003 and HDF-017 may move to AC if their individual criteria are satisfied.
Then: record, update M2.3 and ADR-065 to Accepted, resolve TD-11, move only individually verified requirements to AC, keep HDF-033, HDF-034, HDF-064 and HDF-066 blocked as DD-022b documents, confirm M10.1 unblocked.

## 2. What was implemented for the decision
| Item | Implementation | Evidence |
|---|---|---|
| TD-83 | `security/nul-refusal.ts`, registered in `configure-app.ts` (so the tests run the production setup): a global guard checks body, query, path parameters and cookies before route guards; a global pipe checks what is parsed later (multipart fields). One message, 400. File contents are not text and may contain zero bytes; a NUL in a multipart part header is already refused by the multipart parser | unit `nul-refusal` (23 cases incl. 100 000-deep and circular values); e2e `nul-refusal`: **every documented route** (public and staff, 222 operations) in query, path and body, signed in and not, with her rows and audit events unchanged; real requests for symptoms, conditions, events, allergies, medications, schedules, dose logs, measurements, observations, document upload, sign-up and sign-in, each refused with the NUL and accepted without it; newlines, tabs, emoji, Indian scripts, a literal backslash-zero and percent-00 stored unchanged. The sweep fails when the guard is removed; the upload test fails when the pipe is removed |
| TD-84 | `reproductive-observations.e2e-spec.ts` only | 12 of 12 reruns pass; over 2 000 random signatures the old change left the bytes unchanged 130 times, the new one never. No production defect: the cursor check compares decoded bytes in constant time; a different spelling of the same bytes is the same signature |
| HDF-029 clarification | Each quantity declares exactly one of a unit column, `fixedUnit` or `dimensionless`; ages and durations are fixed units (`menarcheAgeYears`, `onsetAgeYears` in `a`; `gestationWeeksAtEnd` in `wk`; `typicalSleepHours` in `h`; `intervalDays` in `d`, which was not declared at all before); counts and probabilities dimensionless (`plurality`, `confidence`); other numeric columns are listed as non-quantities with a reason. Unit registry **version 2** adds the year `a` (365.25 days, the UCUM definition); nothing else changes; the earlier migrations are compared with version 1 | unit `health-record-registry` (4 new tests, over every numeric column of every health record), `unit-conversion` (the independent Python reference now also derives the year; 1 640 cases) |

## 3. Status changes
| Item | Before | Now |
|---|---|---|
| M2.3 | Planned | **Accepted** |
| ADR-065 | Proposed | **Accepted** |
| TD-11 | Open | **Resolved** |
| TD-83, TD-84 | Open | **Resolved** |
| IDN-088 | PL | **AC** |
| HDF-030 | PL | **AC** |
| HDF-031 | IP | **AC** |
| HDF-063 | PL | **AC** |
| HDF-065 | PL | **AC** |
| MED-003, MED-006, MED-020 | IP | **AC** |
| REP-026 | IP | **AC** |
| HDF-029 | PL | PL (held) |
| HDF-017 | PL | PL (not satisfied) |
| HDF-003 | IP | IP (not satisfied) |
| HDF-033, HDF-034, HDF-064, HDF-066 | PL | PL (blocked on DD-022b) |

## 4. Why HDF-029, HDF-017 and HDF-003 did not move (a correction of my Stage E recommendation)
[M2.3-STAGE-E](M2.3-STAGE-E.md) section 7 recommended all three, saying partial dates were covered. **That was wrong.** HDF-029's criterion requires partial dates on every remaining record type; M2.3 added none: partial dates exist on conditions, health events and profile sections (HDF-028) and not on symptoms, medications, laboratory results, documents and others. HDF-017 also asks that an unknown event time be represented explicitly, which depends on the same work, and HDF-003 depends on HDF-017. All three stay open, with no milestone now holding the partial-date work: **an owner decision is needed on where it goes.**

## 5. Recorded with the acceptance
- **HDF-031, "original unit retained":** the unit is retained and never converted; for a typed measurement the stored text is the registry's spelling of that unit (`lbs` is stored `lb`), not her keystrokes. The first draft of ADR-065 wrongly said the text is kept as entered; corrected. If you want the exact entered spelling kept as well, that is a small additive change.
- **REP-026:** the indicator code is optional, so an indicator can still be recorded with only present, absent or unknown.
- **UCUM licence:** read 2026-12-07; whether a notice is required when only codes are used is not settled (ADR-065); legal review before release.
- **M10.1 is unblocked:** its only dependency in the tracker is M2.3, now Accepted. M7.4 still needs M10.1.

## 6. Verification (2026-12-07, 08:11 to 08:16Z, every step exit 0)
Backend unit **1257/1257** (82 files); end-to-end **1226/1226** (78 files); Python 1124/1124; tsc; build; OpenAPI up to date; lint at the 11-warning baseline, 0 errors; schema diff against `femme_test` empty; ruff; trace 985 requirements, 0 problems; gitleaks clean (378 changed files). `femme_test` still holds 4 staff accounts from my M7.2 and M7.3 probes (they own registry rules the database refuses to delete).

## 7. Still open and not decided by this acceptance
DD-022b, DD-016, DD-055, DD-047, R-08, R-33, R-38, R-39, R-40, TD-80 (rotate the old token in `backend/.env`), TD-82, TD-85, the legacy 7-day constant in `policy.py` (M3.5), and the commit plan for all uncommitted work.
