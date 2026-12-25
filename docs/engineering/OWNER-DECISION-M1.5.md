# M1.5 Health profile & preferences completion — acceptance record

Milestone: M1.5 (P1). Design: [M1.5-PLAN](M1.5-PLAN.md), frozen 2026-12-05, amendments 1–5. The plan's SHA-256 after amendment 5 is `9eb8f55c7aadedf7c25bfa9086daf458cdc6da5fdd9443af168d77993a4e9cc5`.
Evidence trail:
- [milestone tracker](../roadmap/MILESTONE-TRACKER.md): stage A, B and C evidence, the acceptance audit and its remediation;
- [task log](README.md);
- [risk register](RISKS-AND-DEBT.md);
- [API contract](../api/M1.5-PROFILE-AND-DATES.md).

## 1. Owner decision: acceptance (2026-12-05)

**Decisions (owner, 2026-12-05):**
- "Accept M1.5".
- Accept R-20 as an explicitly deferred dependency risk, with every advisory detail preserved.
- Accept ME5 as an explicitly deferred verification gap under the M0.3 caveat; the runtime image stays unverified.
- Fix TD-56.
- Change ADR-045 to ADR-050 to Accepted.

| Item | Status before | Status now |
|---|---|---|
| ADR-045 Profile sections and one-record principle | Proposed | **Accepted** |
| ADR-046 Partial dates and time semantics | Proposed | **Accepted** |
| ADR-047 New scopes and AND authorisation | Proposed | **Accepted** |
| ADR-048 Legacy profile JSON preservation | Proposed | **Accepted** |
| ADR-049 `UserPreferences` | Proposed | **Accepted** |
| ADR-050 Health-data-use registry (lifestyle default-deny) | Proposed | **Accepted** |
| ADR-052, ADR-053 | Accepted | Accepted (unchanged) |
| ADR-051 Blood-pressure entry limits | Proposed | Proposed (unchanged; M2.2 scope, held for CR-001) |
| M1.5 Health profile & preferences completion | In progress | **Accepted** |
| FND-047, HDF-001, HDF-015, HDF-028, IDN-001, IDN-002, IDN-003, IDN-004, IDN-005, IDN-006, IDN-008, IDN-009, IDN-018, IDN-085, IDN-087, IDN-090 | TS | **AC** |
| R-20 | Open | **Accepted as an explicitly deferred risk** |
| R-32 (ME5, runtime image contents) | — | **Accepted as an explicitly deferred verification gap; unverified** |
| TD-56 | Closed (Priority column missing) | Closed, Priority `M1.5` (formatting fixed) |

No other requirement, milestone or phase status changed.

## 2. Acceptance criteria (plan §8)

| # | Criterion | Evidence | Result |
|---|---|---|---|
| 1 | Typed data; no JSON blob is the only copy; no duplicate condition, event or medication representation | Typed section tables with provenance and revisions (stage B). Legacy JSON is preserved by value and hash (stage A, `profile-foundation-migration`). Conformance tests: no copies in profile tables, one identity, one mapper | Met |
| 2 | Literal condition status, exact-status filter, INACTIVE never shown as resolved, on the overview and the medical-history view | e2e `shared-record-dates` (overview; medical history after remediation); mutation K11 caught by each view's test | Met |
| 3 | Partial dates: never more precise than supplied; CHECKs; independent of the preference and process zones; insufficient precision excluded; undated listed separately; capture zone rules | unit `partial-date`, `record-dates`; e2e `profile-sections`, `shared-record-dates` (MONTH/YEAR CHECKs, capture, DST, preference changes), `shared-record-dates-migration`; identical results under 4 process zones; §4.6 mutations all caught (preference-zone interpretation, midpoint imputation, default zone, invalid zone, first-of-period) | Met. Insufficient-precision handling exists in `PartialDate`, but no M1.5 calculation uses it yet |
| 4 | AND scopes refused with one scope, on both paths | unit `access-control.service.spec` (both paths, mutation AND→OR); e2e `break-glass` | Met |
| 5 | Scope coverage; lifestyle default-deny; goals, preferences and legacy data owner-only | e2e `profile-sections`, `shared-record-dates`, `record-revisions` (goal history owner-only; categorised and once-categorised event history, amendment 5); reader allow-list conformance | Met |
| 6 | Allergies: five cases, refuted retained, immutable assertion, revision reasons | e2e `profile-sections`; database guard mutations | Met |
| 7 | Pregnancy rules (one identity, one ongoing under a race, no inference, MIXED/OTHER, STATED basis, plurality, conflict correction, M12 rules in ADR-045) | e2e `profile-sections`; CHECK and guard mutations; ADR-045 records the M12 acceptance rules | Met |
| 8 | Contraception CHECKs, cross-user link refused at the database, new period on resumption, system revision on medication deletion | e2e `profile-sections`, `profile-sections-migration`, `record-revisions` | Met |
| 9 | Goals: catalogue uniqueness among active goals, several OTHER goals, transitions, key immutable | e2e `profile-sections` (including races) | Met |
| 10 | Assertions: applicability, supersession in the same transaction (including conditions, events and admissions), no inferred negative | e2e `profile-sections`, `shared-record-dates`; mutations | Met |
| 11 | Legacy data: 100% preserved, NULL vs JSON null, frozen source, never shared or AI-visible, rollback, failure recovery and re-apply | e2e `profile-foundation-migration`, `health-profile` | Met |
| 12 | Profile and preferences: past civil DOB, cross-user refused, overview from shared records, per-section completeness that never blocks, preferences validated, old columns frozen, DAY rename | e2e `health-profile`, `shared-record-dates`, `health-timeline` | Met |
| 13 | Every M1.5 requirement Tested with evidence; parents only when all children are Tested | §3 below. HDF-001 is accepted because HDF-014 (AC) and HDF-015 (AC) are. IDN-007, IDN-013, IDN-014 and HDF-017 stay open (children in later milestones) | Met |
| 14 | Quality bar: mutation checks across all invariants; full suites, lint, build, gitleaks and audit; `trace.py --check`; migrations on scratch databases; the M0.3 caveat carried forward | The final verification below. **`pnpm audit --prod` fails on R-20, accepted as an explicitly deferred risk (§4).** The M0.3 caveat is carried forward as R-32 | Met, with R-20 and R-32 explicitly accepted |

**Final verification** (log `final-verification.log`, 2026-12-05 11:51–11:53Z; every step exited 0; no source, test or migration file changed afterwards):

| Check | Result |
|---|---|
| Unit | 742/742 |
| e2e | 772/772 across 53 files |
| `tsc` (CI config) | clean |
| Build | OK |
| oxlint | 0 errors / 11 warnings |
| Guarded schema diff (femme_test) | empty |
| ruff / pytest | clean / 65/65 |
| `trace.py --check` | passes |
| gitleaks (changed files) | clean |
| Staff accounts left | 0 |

The documentation changes for this acceptance were re-checked with `trace.py --check` and gitleaks afterwards (§6).

## 3. Requirements

All 16 assigned requirements were TS before acceptance. Each one's evidence names test suites that exist in the repository; per-requirement evidence is in the product tables and [TRACEABILITY](TRACEABILITY.md).

| Requirement | Evidence (summary) |
|---|---|
| FND-047 | Provenance on every section response and assertion (`GET` and `PUT`); provenance CHECK and guard on all section tables |
| HDF-001 (parent) | Both children are AC: HDF-014 (M2.1) and HDF-015 |
| HDF-015 | Typed sections; legacy preservation; conformance tests |
| HDF-028 | Partial dates on sections, conditions and events; timeline semantics; migration |
| IDN-001 | One identity; one reader; overview from canonical records |
| IDN-002 | Past civil DOB; cross-user access refused |
| IDN-003 | Medical-history view with partial dates, provenance and revisions |
| IDN-004 | Reproductive history, pregnancies and contraception; categorised procedures; admissions |
| IDN-005 / IDN-006 | Overview: literal conditions; current and past medications |
| IDN-008 | Typed family history; optional, never counted missing |
| IDN-009 | Typed lifestyle; default-deny; reader allow-list |
| IDN-018 | Per-section completeness; guidance only |
| IDN-085 | Goals: lifecycle, uniqueness, owner-only |
| IDN-087 | Preferences API |
| IDN-090 | Allergy state model and `ALLERGIES` scope |

## 4. Accepted deferred risks

**R-20: production dependency advisories (accepted as an explicitly deferred risk).** From `pnpm audit --prod --json` and `pnpm-lock.yaml`, 2026-12-05:

| Package (installed) | Advisory | Severity | Title | Patched | Reached via | Runtime assessment |
|---|---|---|---|---|---|---|
| `cross-spawn` 7.0.6 | GHSA-ghv9-86vm-4v8m | critical | Command injection on Windows when spawning batch files | ≥7.1.0 | `prisma` → `@prisma/dev` 0.24.17 → `foreground-child` 3.3.1; `argon2` 0.45.2 install script → `cross-env` 10.1.0 | Windows-only; used only at install time or in CLI tooling; FEMME runs on Linux; not reachable from request paths |
| `cross-spawn` 7.0.6 | GHSA-m6qr-m48x-3xhh | high | Argument injection on Windows via backslashes before a double quote | ≥7.1.0 | as above | as above |
| `cross-spawn` 7.0.6 | GHSA-w3gc-668g-rf8f | high | Command injection on Windows when the command is not a plain program name or path | ≥7.1.1 | as above | as above (advisory published after R-20 was first recorded) |
| `effect` 3.20.0 | GHSA-7589-6fvf-x4pw | high | ReDoS in `Schema.TemplateLiteral` compiled regex | ≥3.22.1 | `prisma` → `@prisma/config` 7.10.1 (exact pin) | Prisma CLI only, parsing FEMME's own config (trusted input); not reachable at runtime |

- **Why these are production findings:** `prisma` is a dev dependency of the backend, but it appears in the `--prod` audit because `@prisma/client` declares it as an optional peer.
- **No FEMME source imports any of these packages.**
- **All four predate M1.5:** the lockfile is unchanged since `6e68661`.
- **Upgrade paths:**
  - `cross-spawn` 7.1.1 fits both dependents' `^7.0.6` ranges, so a lockfile refresh would do;
  - `effect` needs a Prisma release that moves the exact pin.

  Both are deferred to a separately approved dependency change.
- **Consequence:** the CI `dependency-audit` job keeps failing until then.

**R-32 (ME5): runtime image contents (accepted as an explicitly deferred verification gap).** The pruned production runtime image has not been built or inspected locally because of Docker registry timeouts on this network (the M0.3 caveat). Its contents, including whether the Prisma CLI tooling stays after `pnpm prune --prod`, remain **unverified**. This record does not mark them verified.

## 5. Carried open, not blocking acceptance

| Item | Status |
|---|---|
| TD-47 | Clinical definition of condition statuses; the overview stays literal until clinical governance acts |
| TD-51 | Frozen legacy columns until M2.7 (OD-8) |
| TD-52 | Goal catalogue reviewed by the owner, not clinical governance |
| TD-55 / DD-057 | No profile identity delete route until M2.7 |
| TD-59 | Contract documented; API versioning before the first external client |
| TD-60 | Time-zone validity checked in the API only |
| R-20 / R-32 | §4 |
| Design limitations | Owner-only overview, medical history and timeline; no completeness defined for goals or preferences; events and conditions accept future dates |
| Later milestones | IDN-012, IDN-017 (M2.5); IDN-086 (M4.5); IDN-088, HDF-029 (M2.3); IDN-089 (M4.2); IDN-091 (M13.2) |

## 6. Records changed for this acceptance

- this record;
- `DECISIONS.md`: ADR-045 to ADR-050 Accepted, history preserved;
- `RISKS-AND-DEBT.md`: R-20 accepted, R-32 added, TD-56 fixed;
- product tables 00, 01 and 06: 16 requirements TS → AC;
- `TRACEABILITY.md`: regenerated;
- `MILESTONE-TRACKER.md`: M1.5 Accepted;
- `MASTER-ROADMAP.md`: the M1.5 dependency corrected to "after M2.1 and M2.2", matching PHASE-DEPENDENCIES and plan §7;
- the task log.

`PHASE-DEPENDENCIES.md` needed no change.

**Not committed:** committing needs a separate owner approval.
