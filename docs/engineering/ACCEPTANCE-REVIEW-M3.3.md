# Acceptance review: M3.3 Rule and relationship registry (2026-12-06)

Prepared for the owner's decision. **M3.3 is not Accepted by this document, and no status is changed.** Acceptance is recorded only by the owner. This review is independent of the build: new probes, a re-run of a sample of the mutation checks, and a full re-verification. **No code, migration, test or status was changed**; the probes ran from a scratchpad harness against `femme_test` (the e2e setup refuses any other database) and left no rows.

**Recommendation: do not accept yet.** One genuine defect in M3.3's own code (F1) must be fixed first. It is small, latent (no consumer exists yet) and becomes live with M7.1. A second finding (F2) is platform-wide and pre-existing, and needs your decision on how to handle it; it does not by itself block M3.3.

## 1. Evidence re-checked for this review

| Check | Result |
|---|---|
| Code-tree fingerprint | `7ffc527b…`, identical to the verification recorded in the results |
| Frozen plan | SHA-256 `ed5db1a1…`, unchanged |
| Full verification (09:02–09:06Z, every step exit 0) | unit 811/811; e2e 940/940 across 63 files; tsc; build; OpenAPI up to date; lint 0 errors / 11 warnings; schema diff empty; ruff; pytest 70/70; trace 973 requirements, 0 problems; gitleaks clean; 0 staff accounts left |
| Independent mutation sample (10 of 95, re-run from scratch) | **10 of 10 caught**: R06, R13, R19, R24, A03, A04, A07, A19, A33, A36; the tree was restored byte for byte afterwards |
| Residue in `femme_test` after all probes | 0 rules, versions, usage rows, citations, sources, content items and test staff accounts |
| Seeding (plan D10) | The registry is empty; the migration contains no `INSERT` |
| Edits to accepted milestones | Additive only: new error-map entries placed first (no M3.1 entry removed), the module wiring, new permissions and role mapping, a test helper that removes rule rows. The only removed lines are three permission-spec assertions replaced by stricter ones (disclosed in the results). M3.1 and onboarding suites pass unchanged |

## 2. Requirement by requirement

| Req | Acceptance criterion | Evidence | Result |
|---|---|---|---|
| GOV-030 | Rule registry with versions, status, reviewer; services read rules by ID+version | Four tables with every review rule in the migration; 24 database tests; 20 API tests; `RuleRegistryService` reads by `key@version` | **Met, except F1:** the read by version misbehaves for a missing or fractional version |
| GOV-034 | `RuleUsage` is append-only; the report lists every registered consumer of the earlier versions | Append-only trigger (mutants R28, R30 caught); usage and affected-report tests; module declarations (none yet) | **Met.** Content and findings consumers arrive with GOV-035 and CXI-046; F3 is a minor input-handling gap |
| CXI-040 | Registry write requires reviewer role; no AI service account has write access | Permission plus the role check in the service (unit-tested for five roles); the intelligence service token (bearer and four header forms) and patient tokens refused on every route; a revoked role is refused on the very next request (probe A1) | **Met.** Distinct accounts, not provably distinct people (R-33) |
| CXI-045 | Each field is a required column enforced by the database; an approval without any field is refused | Required, format-checked columns including NULL lists; the database computes the hash; 24 database tests and mutants | **Met** |

Parents unchanged and open: GOV-031 (M3.2) and CXI-041 (M7.1).

## 3. Findings

| ID | Severity | Finding | Evidence (probe) | Reachable today? |
|---|---|---|---|---|
| **F1** | **High, latent** | **The registry can return a different version from the one asked for.** `get(key, undefined)` returns version 1 (an arbitrary first match); `get(key, 1.5)` and `get(key, 1.0000001)` return version 1; `get(key, 2.9)` returns version 2. Prisma ignores an undefined filter and truncates a fractional number. For an API whose purpose is to pin `key@version` so a historical finding can find its *original* rule (GOV-033), silently returning another version is the worst failure mode. Other bad inputs (NaN, null, a string, 2^40) throw raw Prisma errors | R get probes | Not through HTTP; no consumer exists (`RULE_DEPENDENCIES` is empty). **Becomes live with M7.1** |
| F2 | Medium, platform-wide | **A NUL byte in any text field returns HTTP 500, not 400.** PostgreSQL cannot store `\u0000`. Confirmed in M3.3 (method, purpose, a parameter string, the reason), in accepted M3.1 (evidence-source title, content body) and in the patient symptom module. Nothing is stored or corrupted (the transaction rolls back), but it produces error-level noise and a trivial way to trigger server errors | H1 to H4, N1 to N4 | Yes, any text field |
| F3 | Low | The internal usage index accepts a consumer reference over 200 characters or blank and fails with a raw Prisma error instead of a clean refusal | U probes | Internal only |
| F4 | Low | The next review date has no upper bound: `9999-12-31` is accepted, which defeats periodic review | D probes | Yes (reviewers) |
| F5 | Low (design note) | `latestApproved` returns the highest version *number*, not the most recently approved: approving v2 and then v1 gives v2 | O1 | Yes |
| F6 | Low | Control characters (BEL) and a right-to-left override (U+202E) are accepted in free text; a rendering and spoofing concern for later screens | H11, H12 | Yes (staff-authored) |
| F7 | Info | If the author loses the clinical reviewer role, another reviewer can still approve the draft; an author without the role cannot edit or submit (permission is derived from the role). R-33's third caveat, confirmed | A3, A4 | Yes |
| F8 | Info | The rules list is capped at 200 rows with no paging (the same gap as TD-70) | n/a | Yes |

## 4. What held under attack

Concurrency: two reviewers approving the same version at once gave exactly one approval and one clean conflict (C1); approve against request-changes at once gave one winner with a consistent stamp (C2); an author's edit against submit at once was consistent with no lost update (C3); six concurrent new versions numbered 2 to 7 without a gap (C4). Authorisation: a role revoked mid-session is refused on the next request, and a disabled account's token is refused (A1, A1b, A2). Hostile input: a 2 MB body is refused (413); `__proto__` and `constructor.prototype` in parameters pollute nothing and the stored object is unaffected; a Cyrillic look-alike key and a key with a trailing newline are refused; impossible dates (`2026-02-30`, month 13, year 0) are refused with the stable code, and non-ISO formats are refused; query-string and path-parameter injection are refused. The definition hash is identical for the same parameters in a different key order. All the direct-database bypasses of the M3.1 audit (status regression, class and identity change, definition change, hash overwrite, deleting an approved version, editing or deleting usage, NULL lists, APPROVED on insert, moving a version to another rule) were refused or are no-ops.

## 5. Owner safeguards

| Safeguard | Held? |
|---|---|
| No clinical rule authored, seeded or approved; the registry is empty | Yes |
| The P0 exception covers M3.3 with synthetic data only | Yes (no real data anywhere) |
| R-08 open; no status move, commit, push, merge or deploy | Yes |
| Development database untouched | Yes (`femme_test` only) |
| Frozen plan unedited | Yes |

## 6. Recommended corrective stage (needs your approval; nothing done)

1. **F1 and F3:** the registry and usage services validate their inputs: a version must be an integer of at least 1 within the database's range, a reference must be non-blank and within its limit; an invalid call is a clean not-found or refusal, never another version. Tests for each bad input and a mutation check on the guard.
2. **F2:** decide how to handle the platform-wide NUL byte: my recommendation is one cross-cutting input rule (a global validation step that refuses `\u0000`, and optionally other control and bidirectional characters, with a 400) applied once for all modules, as a separate small corrective task because it touches accepted milestones; F6 would be decided with it.
3. **F4:** a policy decision: an upper bound for the next review date (for example a few years), enforced in the API and the database.
4. F5, F7 and F8: recorded (F5 as a documented behaviour for M7.1's consumers; F7 under R-33; F8 under TD-70); no change.

After F1 and F3: my recommendation would be GOV-030, GOV-034, CXI-040 and CXI-045 to TS and M3.3 to Tested. Acceptance is yours alone.

## 7. Decisions needed

1. Approve the corrective stage for F1 and F3?
2. How should F2 (NUL bytes, platform-wide) be handled: one cross-cutting rule now, or recorded as debt for later?
3. Set a limit for the next review date (F4), or leave it open?

## 8. Update after the corrective stage (owner approved F1 and F3, 2026-12-06)

| Finding | Resolution |
|---|---|
| **F1** | **Closed.** The registry refuses a malformed key or version before any query; a valid reference queries for exactly that version. Unit and database-backed tests; 24 of 25 guard mutants caught, 1 equivalent; the original probes now return clean errors only |
| **F3** | **Closed.** The usage index refuses a bad type, reference, key or version with a clean error |
| F2 | **Open, awaiting your decision:** NUL bytes (TD-75) |
| F4 | **Open, awaiting your decision:** an upper bound for the next review date |
| F5 to F8 | Recorded as notes or under existing items (R-33, TD-70); no change |

**Re-verification** (09:12–09:16Z, every step exit 0): unit 820/820; e2e 942/942; lint at the baseline; fingerprint `d9b71298…7aff`; the plan hash is unchanged.

**Recommendation now:** with F1 and F3 closed, GOV-030, GOV-034, CXI-040 and CXI-045 PL to TS and M3.3 Planned to Tested are justified. F2 and F4 do not block them (F2 is platform-wide, F4 is a policy limit). Acceptance remains yours. **Moved 2026-12-06 with the owner's approval:** GOV-030, GOV-034, CXI-040, CXI-045 to TS and M3.3 to Tested; not Accepted.
