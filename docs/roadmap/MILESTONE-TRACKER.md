# FEMME Milestone Tracker

Status vocabulary: **Planned** · **Ready** (preconditions met) · **In progress** · **Blocked** · **Implemented** (code complete) · **Tested** (automated tests executed and passing, evidence recorded) · **Accepted** (acceptance criteria verified and agreed) · **Production validated** (verified in production).
A milestone is **never** marked beyond Implemented without recorded evidence (command, date, result) in its *Evidence* line. Process: [GOVERNANCE.md](../engineering/GOVERNANCE.md). Phases: [MASTER-ROADMAP.md](MASTER-ROADMAP.md). Requirement lists per milestone are generated in [COVERAGE-REPORT.md](COVERAGE-REPORT.md).

**Standard exit gate** (applies to every milestone, in addition to its specific gate):

1. All requirements assigned to it meet their acceptance criteria.
2. CI is green, with no reduction in tests or coverage.
3. New or changed records are wired into the timeline, export, deletion, consent and audit (FND-040).
4. A security/privacy review note is recorded.
5. Traceability, risks, decisions and this tracker are updated.

## Summary

| ID | Title | Phase | Status | Depends on | Specific exit criterion |
|---|---|---|---|---|---|
| M0.1 | Build integrity & calendar-date contract | P0 | Tested | — | build green; unit 419/419; e2e 442/442 (2026-12-04) |
| M0.2 | Repository hygiene & versioned baseline | P0 | Tested | M0.1 | code committed on a branch with approval; storage ignored; `.env.example` |
| M0.3 | CI pipeline & reproducible environments | P0 | Implemented | M0.2 | PR pipeline runs all suites incl. intelligence service |
| M0.4 | Documentation system & engineering governance | P0 | Implemented | — | product/architecture/roadmap docs + trace tool pass `--check` |
| M0.5 | Operational baseline | P0 | Accepted | M0.3 | structured logs, full health checks, error model |
| M1.1 | Session & API security hardening | P1 | Tested | M0.3 | logout, sessions, rate limits, headers/CORS, enumeration-safe |
| M1.2 | Password recovery, MFA & account recovery | P1 | Tested | M1.1 | reset, TOTP, recovery codes, lockdown flows e2e |
| M1.3 | Consent bootstrap & consent centre | P1 | Tested | M1.1 | fresh DB has ACTIVE policies; consent centre API |
| M1.4 | RBAC, staff access & audit review | P1 | Tested | M1.2 | staff roles with MFA; break-glass; audit search |
| M1.5 | Health profile & preferences completion | P1 | Accepted | M2.1, M2.2 | typed profile sections replace JSON without data loss |
| M1.6 | Adaptive onboarding | P1 | Accepted | M1.5 | journey-based onboarding API; unit 820/820, e2e 942/942 (2026-12-06) |
| M2.1 | Provenance & verification taxonomy | P2 | Accepted | M0.3 | 7-class provenance on every record type |
| M2.2 | Correction history & record revisions | P2 | Accepted | M2.1 | revision history for all record types; BP pairing |
| M2.3 | Standardisation & controlled vocabularies | P2 | Accepted | M2.1, DD-022 | units registry + vocabularies in use; headless backend half; unit 1257/1257, e2e 1226/1226, pytest 1124/1124, trace 985 clean (2026-12-07) |
| M2.4 | Duplicate detection & reconciliation | P2 | Accepted | M2.1 | duplicate candidates + reconciliation API |
| M2.5 | Timeline completion | P2 | Accepted | M2.1 | condition/symptom filters; corrections visible |
| M2.6 | OpenAPI contract & idempotency | P2 | Accepted | M1.1 | OpenAPI generated + CI diff; idempotency keys |
| M2.7 | Data rights v1 (export, deletion, retention, closure) | P2 | Accepted | M2.1 | export & deletion e2e across all current data |
| M2.8 | Partial dates on the remaining record types | P2 | Accepted | M2.3 | partial dates on every remaining record type; headless backend half; unit 1280/1280, e2e 1287/1287, pytest 1124/1124, trace 985 clean (2026-12-07) |
| M2.9 | Offline sync, server half (S3) | P2 | Accepted | M2.4, M2.6 | replayed offline changes apply once; conflicts refused, never overwritten |
| M3.1 | Evidence sources & content model | P3 | Accepted | M1.4 | registries with review metadata; unit 799/799, e2e 896/896 (2026-12-06) |
| M3.2 | Content review workflow & CMS | P3 | Accepted | M3.1 | draft→review→publish→retire with audit; the review action enforces the clinical reviewer role (R-34); evidence-source history, a snapshot at approval and a flag on retired or reassessed sources (R-35) |
| M3.3 | Rule & relationship registry | P3 | Accepted | M3.1 | versioned rules read by services by id@version; unit 820/820, e2e 942/942 (2026-12-06) |
| M3.4 | Safety rules & emergency guidance | P3 | Tested | M3.3 | rule engine + reviewed guidance + crisis path; mechanism tested (unit 2033/2033, e2e 2245/2245, pytest 1372/1372, 2026-12-12); not Accepted: no approved rule or guidance, no crisis detection |
| M3.5 | Condition & life-stage governance packs | P3 | Planned | M3.2, DD-047 | signed packs for each module before it ships |
| M4.1 | Web foundation | P4 | Planned | M2.6, M1.1 | Next.js app, design system, auth UX, a11y CI |
| M4.2 | Profile, onboarding & consent UI | P4 | Planned | M4.1, M1.3, M1.6 | end-to-end onboarding and consent centre |
| M4.3 | Core record UIs | P4 | Planned | M4.1 | UI for all existing record APIs |
| M4.4 | Timeline UI | P4 | Planned | M4.1, M2.5 | filters, provenance, drill-down, accessible |
| M4.5 | Dashboard v1 & quick logging | P4 | Planned | M4.3 | default dashboard, customise/reset, quick log |
| M4.6 | Data rights & account UI | P4 | Planned | M2.7, M4.1 | export/delete/close + security centre UI |
| M5.1 | Encrypted private object storage | P5 | Accepted | ADR-013 | documents encrypted at rest; deletion purges |
| M5.2 | Document intake & classification | P5 | Accepted | M5.1 | all document types; classifier suggestion |
| M5.3 | Extraction quality & evaluation | P5 | Accepted | M5.2 | eval harness with thresholds (DD-024) |
| M5.4 | Document review & history UI | P5 | Planned | M4.1, M5.3 | review UI with evidence; history |
| M5.5 | Laboratory intelligence | P5 | Accepted | M2.3, M5.4 | lab history API, trends, TSH/T3/T4 |
| M5.6 | Real-world extraction hardening | P5 | Planned | M5.4, M6.4 | real documents measured; harder layouts; unreadable pages; reviewed AI-assisted reading; calibrated confidence |
| M5.7 | Condition mentions in documents | P5 | Tested | M5.3, M10.2 to M10.9 | explicit mentions only; her yes for the record and again for the module; measured, consented; **partially accepted** by the owner 2026-12-13; unit 2087/2087, e2e 2336/2336, pytest 1383/1383; made-up documents only, no screens |
| M6.1 | Threat model & security assessment | P6 | Accepted | P1, P2, M5.1 | threat model + external assessment, criticals fixed |
| M6.2 | Backup, restore & DR baseline | P6 | Planned | M0.5 | encrypted backups, restore drill passed, RPO/RTO set |
| M6.3 | Incident response | P6 | Planned | M6.1, M6.4 | runbooks + tabletop recorded |
| M6.4 | Compliance (DPDP) & third-party review | P6 | Planned | M2.7 | legal sign-off; vendor assessments |
| M6.5 | Production observability & deployment | P6 | Planned | M0.5 | dashboards, alerts, staged deploys → **Gate G2** |
| M7.1 | Findings & evidence store with recalculation | P7 | Accepted | M2.1, M3.3 | findings store; staleness → recompute; unit 850/850, e2e 1046/1046 (2026-12-06) |
| M7.2 | Reproductive analysis service & prediction jobs | P7 | Accepted | M7.1, M1.3 | predictions generated, consent-gated, superseded; fertility mechanism built, inactive until a reviewed rule; unit 924/924, e2e 1082/1082, pytest 1015/1015, trace 977 clean (2026-12-06) |
| M7.3 | Cycle analytics & calendar | P7 | Accepted | M7.2, M4.3 | calendar, history, trends, phases; headless backend half (S6); unit 1036/1036, e2e 1128/1128, pytest 1124/1124, trace 981 clean (2026-12-06) |
| M7.4 | Cycle-linked symptom & wellbeing logging | P7 | Accepted | M7.3, M10.1 | mood/energy/pain linked to cycle days; headless backend half; unit 1315/1315, e2e 1427/1427, pytest 1124/1124, trace 1005 clean (2026-12-07) |
| M7.5 | Fertility & TTC journey | P7 | Tested | M7.3, M3.5, M10.1 | fertility calendar, BBT chart, TTC records; **partially accepted** by the owner 2026-12-13; unit 2087/2087, e2e 2352/2352, pytest 1383/1383; preview only, no screens, no estimates |
| M8.1 | Notification infrastructure | P8 | Accepted | M0.5 | channels, prefs, quiet hours, caps, dedupe, history |
| M8.2 | Medication reminders | P8 | Accepted | M8.1 | reminders from schedules; no write path to schedules |
| M8.3 | Check-ins & tracking reminders | P8 | Accepted | M8.1 | user-selected check-ins; inactivity handling |
| M8.4 | Clinical-escalation separation | P8 | Planned | M8.1, M3.4 | safety path independent of engagement controls |
| M9.1 | Sharing API & access history | P9 | Planned | M1.3, M2.6 | share lifecycle e2e; owner access log |
| M9.2 | Six-digit access codes | P9 | Planned | M9.1, DD-006, DD-008 | code flows with brute-force protection |
| M9.3 | Doctor-ready reports & PDF generation | P9 | Tested | M9.1 | PDF reports with provenance; consolidated, reviewed and approved by her (CLN-040 to CLN-047); pregnancy sections after M12; M9.1 and M9.2 share only the approved copy. Evidence: owner accepted 2026-12-20; full verification 2026-12-20 (fingerprint 50f6cb0a…): e2e 3019, unit 3408, 21 safeguard removals, four time zones; [stage record](../engineering/M14.4-STAGES-E-F-M9.3.md). Not built: optional AI summary, FEMME AI prepare-report action, sharing (M9.1, M9.2) |
| M9.4 | Specialist directory & credential verification | P9 | Planned | M1.4, DD-038 | evidence-based verification workflow |
| M9.5 | Nearby discovery | P9 | Planned | M9.4 | privacy-conscious location search |
| M9.6 | Appointments and visit preparation | P9 | Planned | M2.5, M9.1 | proposed 2026-12-20 (owner approved in principle with M14.4 plan revision 2, G7); appointment entity, preparation brief, after-visit capture |
| M10.1 | Lifestyle & wellbeing records | P10 | Accepted | M2.3, M2.8 | sleep, stress, mood/energy, food, hydration, activity; headless backend half; unit 1296/1296, e2e 1384/1384, pytest 1124/1124, trace 1003 clean (2026-12-07) |
| M10.2 | Condition module framework | P10 | Tested | M3.5, M7.1 | typed modules, dashboards, report templates; **partially accepted** by the owner 2026-12-13 as the framework only; unit 2044/2044, e2e 2259/2259, pytest 1372/1372; no condition module or approved pack |
| M10.3 | Migraine module | P10 | Tested | M10.2 | module AC + pack signed; **partially accepted** by the owner 2026-12-13; unit 2049/2049, e2e 2275/2275, pytest 1372/1372; pack not signed |
| M10.4 | PCOS module | P10 | Tested | M10.2, M5.5 | module AC + pack signed; **partially accepted** by the owner 2026-12-13; unit 2053/2053, e2e 2287/2287, pytest 1372/1372; pack not signed |
| M10.5 | Thyroid module | P10 | Tested | M10.2, M5.5 | module AC + pack signed; **partially accepted** by the owner 2026-12-13; unit 2057/2057, e2e 2292/2292, pytest 1372/1372; pack not signed |
| M10.6 | Endometriosis module | P10 | Tested | M10.2 | module AC + pack signed; **partially accepted** by the owner 2026-12-13; unit 2064/2064, e2e 2306/2306, pytest 1372/1372; pack not signed |
| M10.7 | Adenomyosis module | P10 | Tested | M10.2 | module AC + pack signed; **partially accepted** by the owner 2026-12-13; unit 2064/2064, e2e 2306/2306, pytest 1372/1372; pack not signed |
| M10.8 | PMDD module | P10 | Tested | M10.2, M3.4 | module AC + crisis path verified; **partially accepted** by the owner 2026-12-13; unit 2083/2083, e2e 2327/2327, pytest 1372/1372; no crisis path; pack not signed |
| M10.9 | Perimenopause & menopause module | P10 | Tested | M10.2 | module AC + pack signed; **partially accepted** by the owner 2026-12-13; unit 2070/2070, e2e 2310/2310, pytest 1372/1372; pack not signed |
| M11.1 | CXI data layer, normalisation & alignment | P11 | Accepted | M7.1, M2.3 | consent-gated assembly; normalised payloads |
| M11.2 | Relationship & feature engine | P11 | Accepted | M11.1, M3.3 | APPROVED relationships only |
| M11.3 | Analytical methods library | P11 | Accepted | M11.2 | golden tests per method |
| M11.4 | Evidence-aware insights & interactive analytics | P11 | Tested | M11.3, M4.4 | finding detail with 9 evidence elements; **partially accepted** by the owner 2026-12-13 ([record](../engineering/OWNER-DECISION-M11.4.md)); unit 2102/2102, e2e 2400/2400, pytest 1383/1383; backend only, no screens, no approved relationship |
| M11.5 | Approved relationship set v1 | P11 | Planned | M11.4, M10.3, M10.4 | each relationship reviewed + scenario tests |
| M11.6 | Personal pattern discovery | P11 | Tested | M11.4, M7.1 | a search of her own records over an approved list of pairs, for women past menopause and women who record their periods; **accepted as built by the owner 2026-12-15** ([record](../engineering/OWNER-DECISION-M11.6.md)); unit 2178/2178, e2e 2456/2456, pytest 1487/1487; synthetic data, no screens; **every definition stays off**: no approved list, reviewer, wording or independent evaluation |
| M11.7 | Lifestyle domains in cross-condition intelligence | P11 | Tested | M11.5, M10.1 | proposed 2026-12-20 (owner approved in principle with M14.4 plan revision 2, G1); sleep, activity and wellbeing check-ins opened by explicit columns, no notes, behind their own consent (ADR-117; food, hydration, lifestyle profile and journal stay closed); built as H1, awaiting owner acceptance, [record](../engineering/H1-STAGES.md) |
| M12.1 | Life-stage transitions | P12 | Tested | M1.6, M8.1 | transitions retain history; pregnancy-ended path; **accepted as built by the owner 2026-12-16** ([record](../engineering/OWNER-DECISION-M12.1.md)); unit 2209/2209, e2e 2483/2483, pytest 1487/1487; headless backend half, synthetic data, no screens; no pregnancy notification kind yet; support content waits for a clinical reviewer |
| M12.2 | Pregnancy journey | P12 | Tested | M12.1, M3.5 | dating basis, EDD, week, milestones, journal |
| M12.3 | Maternal tracking & pregnancy tools | P12 | Planned | M12.2, M3.4 | tools + urgent rules |
| M12.4 | Pregnancy education & safety | P12 | Planned | M12.2, M3.2 | reviewed content; safety rules 100% tested |
| M12.5 | Postpartum recovery & feeding | P12 | Planned | M12.1 | recovery, check-ins, feeding logs |
| M12.6 | Dependents, guardians & baby records | P12 | Planned | M12.5, DD-003, DD-004 | dependent isolation proven |
| M13.1 | AI platform foundation & privacy controls | P13 | Tested | P6, DD-030 | provider adapter, consent, memory, retention, monitoring; **accepted as built by the owner 2026-12-18** ([record](../engineering/OWNER-DECISION-M13.1.md)); backend only, synthetic data, stand-in provider, no chat route |
| M13.2 | Orchestrator & permission-aware retrieval | P13 | Tested | M13.1, M7.1 | decision priority enforced; retrieval eval; **accepted as built by the owner 2026-12-18** ([record](../engineering/OWNER-DECISION-M13.2.md)); backend only, synthetic data, no model called, no screens |
| M13.3 | AI safety layer & evaluation harness | P13 | Tested | M13.2, M3.4 | safety/injection/leakage suites as CI gate; **accepted as built by the owner 2026-12-18** ([record](../engineering/OWNER-DECISION-M13.3.md)); backend only, synthetic data, stand-in model, no real model called, no screens |
| M13.4 | Assistant v1 | P13 | Tested | M13.3 | grounded answers for AI-002 cases; **accepted as built by the owner 2026-12-19** ([record](../engineering/OWNER-DECISION-M13.4.md)); backend only, synthetic data, stand-in model, no real model called, no screens |
| M13.5 | Conversational text logging | P13 | Tested | M13.3 | drafts + confirmation; zero fabrication; **accepted as built by the owner 2026-12-19** ([record](../engineering/OWNER-DECISION-M13.5.md)); sixteen kinds of draft; backend only, synthetic data, stand-in model, no real model called, no screens |
| M13.6 | Controlled AI actions | P13 | Tested | M13.5 | tool policy with confirmation tokens; accepted 2026-12-19 (plan frozen, built, three departures accepted, ADR-105 accepted) |
| M13.7 | Multilingual assistance | P13 | Tested | M13.4, M3.2 | reviewed translations for safety content; audit 2026-12-19; F1 (the client chose the language and could switch the urgent-symptom screen off) fixed 2026-12-19 at the owner's word; languages en, te, hi, kn named by the owner (DD-044); plan approved and frozen 2026-12-19, stages A to D built and verified; accepted as Tested 2026-12-20 with the five departures and ADR-106; open: live evaluation (needs the owner's key) and native clinical and linguistic review of all te, hi, kn text (DD-047) |
| M13.9 | Condition-journey data for FEMME AI | P13 | Tested | M13.2 | PMDD days, fertility attempt days, bleeding days and life stage readable by FEMME AI, columns reviewed one by one; accepted 2026-12-19 (plan frozen, built, column review approved, ADR-104 accepted) |
| M13.10 | Conversational logging for every domain | P13 | Planned | M13.5 | every record she can write in the app she can say, by the same machinery; four waves (conditions, fertility and pregnancy, care and history, the coverage guard and corrections); clinical statements (diagnosis, allergy, medicine) need two confirms; a test fails the build when a new write route has neither a chat kind nor an approved exemption. **Added 2026-12-19 at the owner's request**; [audit](../engineering/M13.10-AUDIT.md) and frozen [plan](../engineering/M13.10-PLAN.md) (2026-12-19); **wave 1 accepted by the owner 2026-12-19** ([record](../engineering/OWNER-DECISION-M13.10-WAVE-1.md)); **wave 2 accepted by the owner 2026-12-19** ([record](../engineering/OWNER-DECISION-M13.10-WAVE-2.md)); waves 1 to 3 accepted; all waves accepted; build complete, every writing route accounted for; stays Planned until the live evaluation has run; wave 4 not started |
| M13.8 | Voice companion | P13 | Planned | M13.4, S1 | calm default voice; a loved one's voice only from that person's own consent; labelled synthetic; safety messages never in a cloned voice; revocable |
| M14.1 | Preference store & transparency | P14 | Tested | M4.5 | preferences explicit vs inferred, visible, resettable |
| M14.2 | Adaptive experience & stability | P14 | Tested | M14.1 | adaptations with stability + safety pinning |
| M14.3 | Personalisation evaluation | P14 | Tested | M14.2 | evaluation metrics live |
| M14.4 | Proactive observations & follow-ups | P14 | Tested | M8.1, M11.4 | record-supported proactive messages only. Evidence: owner accepted stages A to H 2026-12-20; full verification 2026-12-20 (fingerprint e5e83175…): e2e 3039, unit 3440, OpenAPI 314 paths, lint 11, trace and threat model clean, 29 safeguard removals, four time zones; [stage records](../engineering/M14.4-STAGES-G-H.md). Not built, named in the plan: periodic summaries, goal progress, environmental and behavioural signals (contracts only) |
| M14.5 | AI–PAHE integration | P14 | Tested | M13.4, M14.2 | style/suggestions without health inference |
| M15.1 | Mobile foundation | P15 | Planned | M2.6, ADR-012 | Expo apps, secure auth, push |
| M15.2 | Mobile core parity | P15 | Planned | M15.1 | logging, timeline, document capture |
| M15.3 | Offline logging & sync | P15 | Planned | M15.2, M2.6 | idempotent sync; conflicts surfaced |
| M15.4 | Voice interaction | P15 | Planned | M15.2, M13.5 | voice logging + transcript review; voice eval |
| M15.5 | Image-based observations | P15 | Planned | M15.2, M13.3 | image consent; assistive eval |
| M16.1 | Integration framework | P16 | Planned | M2.4, M2.1 | connected sources, provenance, history, revocation |
| M16.2 | HealthKit & Health Connect | P16 | Planned | M16.1, M15.1 | device imports with provenance |
| M16.3 | Wearables | P16 | Planned | M16.1, DD-040 | provider connectors |
| M16.4 | Labs, providers & FHIR | P16 | Planned | M16.1, M5.5 | FHIR mapping round-trip |
| M16.5 | ABDM-compatible integration | P16 | Blocked | M16.4, DD-041 | eligibility + approval documented |
| M17.1 | Behaviour signal collection | P17 | Planned | M15.1, M1.3 | per-signal consent; platform matrix |
| M17.2 | Behaviour baseline & change engine | P17 | Planned | M17.1, M11.3 | change findings as questions only |
| M17.3 | Wellness experiences | P17 | Planned | M10.1, M3.2 | reviewed suggestions & resources |
| M17.4 | Environmental context signals | P17 | Planned | M17.1, M9.5 | proposed 2026-12-20 (owner approved in principle with M14.4 plan revision 2, G5); coarse-location consent, provider adapter, region-level environment records, association-only; needs a provider decision |
| M18.1 | Social profiles & graph | P18 | Planned | M1.4 | social never authorises health access (tests) |
| M18.2 | Communities & moderation | P18 | Planned | M18.1, M3.4 | moderation + anonymity protections |
| M18.3 | Messaging | P18 | Planned | M18.2 | DMs with block/report |
| M18.4 | Partner mode & trusted-person sharing | P18 | Planned | M18.1, M9.1 | partner/trusted sharing via share model |
| M19.1 | ML governance & data readiness | P19 | Planned | M11.5, M13.3 | model registry, data readiness criteria |
| M19.2 | Candidate model validation | P19 | Planned | M19.1 | only VALIDATED models user-facing |
| M20.1 | Scale & performance | P20 | Planned | M6.5 | load tests meet DD-012 targets |
| M20.2 | DR drills & continuous security | P20 | Planned | M6.2, M6.1 | periodic drills + reassessments |
| M20.3 | Product & intelligence analytics | P20 | Planned | M1.3 | privacy-conscious metrics |
| M20.4 | Regional languages & translation review | P20 | Planned | M13.7, M3.2 | reviewed language packs |
| M20.5 | Production validation programme | P20 | Planned | Gate G2 | PV evidence per capability → **Gate G3** |

## Milestone detail

Each block lists: scope · preconditions · likely files/modules · tasks · tests · acceptance & exit · documentation updates. *Requirements covered* is generated in [COVERAGE-REPORT.md](COVERAGE-REPORT.md#requirements-per-milestone).

### P0 — Engineering baseline

**M0.1 Build integrity & calendar-date contract.** Status **Tested**. Evidence: 2026-12-04 `tsc --noEmit` clean, `nest build` OK, `vitest run` 419/419, `pnpm test:e2e` 442/442 (with FastAPI on :8010), pytest 65/65. Files: `cycle-records.service.ts`, `cycle-predictions.service.ts`, `cycle-records.service.spec.ts`. Remaining for Accepted: owner review.

**M0.2 Repository hygiene & versioned baseline.** Status **Tested**. Evidence (2026-12-04): `.femme-private-storage/` git-ignored (verified with `git check-ignore`); `.env.example`, `backend/.env.example`, `backend/.env.e2e.example`, `intelligence/.env.example` with key parity to the real files; content scan of all 281 staged files against the 18 real secret values and common key patterns found 0 hits; stale `backend/generated/prisma` removed (moved out of the repo, unreferenced); `tsc` OK, `nest build` OK, unit 419/419, e2e 442/442, pytest 65/65, `trace.py --check` clean; baseline committed on branch `chore/m0.2-repository-baseline` (not pushed). Default storage root left unchanged (ignored instead), so no code change was needed. Remaining for Accepted: owner review; pushing to a remote is a separate decision.
- Scope: git-ignore `backend/.femme-private-storage/` (move the default root outside the repo); `.env.example` for root, backend and intelligence; replace the Nest starter README; remove stale `backend/generated/prisma` (TD-06); commit the existing code to a feature branch.
- Preconditions: **explicit owner authorisation to commit**.
- Files: `.gitignore`, `backend/.gitignore`, `*.env.example`, `README.md`.
- Tests: `git check-ignore` assertions; secret scan clean.
- Exit: no untracked application code; no secrets in history.
- Docs: README, RISKS (R-01, R-02).

**M0.3 CI pipeline & reproducible environments.** Status **Implemented** (2026-12-04), not Tested: the workflow has never run on GitHub because there is no remote. Evidence of local equivalents:
- Python pins: `requirements.txt` / `requirements-dev.txt` / `constraints.txt` (42 packages, pins match the lock).
- `intelligence/ruff.toml`: ruff clean from any directory.
- Intelligence image: built and smoke-tested (healthy, OCR available, non-root uid 10001, read-only filesystem, 401 without token, tests excluded).
- Compose `intelligence` service: e2e 442/442 against it, so TD-16 is closed.
- gitleaks v8.30.0 over full history: 0 leaks. pip-audit 2.10.0 on the lock: 0 known vulnerabilities.
- `pnpm audit --prod --audit-level=high`: exit 1 (3 findings, R-20). The job is expected to fail until R-20 is remediated.
- Docs check clean; oxlint exit 0; pytest 65/65.
- **Backend image not built locally:** three attempts timed out on npm registry access from Docker on this network. The last failure was pnpm 11's supply-chain metadata verification after about 4 minutes. `prisma generate` without `DATABASE_URL`/`.env` was verified on the host. The CI `images` job builds and checks the image on GitHub.

Remaining for Tested: first green run on GitHub, except `dependency-audit` until R-20 is fixed. Then mark checks as required on the default branch.
- Scope: GitHub Actions running typecheck, oxlint, unit, e2e (Postgres/Redis/Mailpit + intelligence service containers), pytest and ruff; pin Python deps (R-12); Dockerfiles for api, worker and intelligence; add the intelligence service to compose (TD-16); dependency and secret scanning.
- Tests: pipeline itself.
- Exit: required checks on the default branch.
- Docs: deployment notes, TD-04/TD-16 closed.

**M0.4 Documentation system & engineering governance.** Status **Implemented** (this task, 2026-12-04).
- Scope: docs/product, docs/architecture, docs/roadmap, GOVERNANCE, trace tool.
- Remaining: owner review → Accepted.

**M0.5 Operational baseline.**
- Scope: structured JSON logging with redaction; consistent error envelope; readiness/liveness covering DB, Redis, queue and intelligence; request IDs; generalised outbox table.
- Files: `main.ts`, `app.module.ts`, new `observability` module.
- Tests: health-check e2e with a dependency down.

Status **Implemented** (2026-12-04), not Tested. Two acceptance criteria of its requirements are unmet:
- OPS-001: "transactions on every multi-write" has not been audited.
- NFR-002: a chaos test killing a worker mid-job has not been done.

M0.3 remains Implemented with its own open items, unchanged.

Delivered:
- **Logging and request context:** `src/observability/` holds the request context, request-ID policy, central redaction, JSON logger, error filter and module.
- **Health:** `src/modules/platform-health/` provides `/health/live`, `/health/ready` and the legacy `/health`. Probes are `DocumentProcessingHealth`, `PrivateStorageHealth` and `IntelligenceHealth`.
- **Queue errors:** `QueueConnectionMonitor` routes BullMQ errors into the logger.
- **Correlation:** `correlationId` flows through outbox → job → processor → `X-Request-ID` to FastAPI. Migration `20261204180000_outbox_correlation_id` is additive and nullable.
- **Generalised outbox table:** deferred to M7.1 (ADR-023, TD-22).

Evidence (2026-12-04):
- `tsc` and `nest build` OK; oxlint 0 errors and 11 warnings, all pre-existing.
- Unit 511/511 (was 419). E2E 465/465 (was 442), including new `observability.e2e-spec.ts` and `outbox-reliability.e2e-spec.ts`. pytest 65/65.
- Migration applied to `femme_test` with `prisma migrate diff` empty (no drift).
- Mutation check: disabling redaction makes 14 redaction tests fail.
- Live server (`node dist/main.js`):
  - a real Redis stop gives `/health/ready` 503 within the 2 s timeout while `/health/live` stays 200, and readiness recovers to 200;
  - 144/144 log lines are valid JSON;
  - none of the bearer token, the health text or the email sent in requests appear in the logs.
- Found and fixed during M0.5: Nest's wrapping of body-parser errors returned V8 `JSON.parse` messages that quote request-body text.

Remaining for Tested: close OPS-001 (transaction audit) and NFR-002 (worker-kill chaos test, TD-24), or re-scope them with owner approval.

Completion plan [M0.5-COMPLETION-PLAN](../engineering/M0.5-COMPLETION-PLAN.md) approved by the owner on 2026-12-05 (D1–D3).
- **W1 (in progress):** the transaction audit found a staff-invitation partial write (TD-62). It is fixed (owner decision A+B): the invitation is issued in the account transaction, plus a CLI `reissue-admin-invitation`.
- **Evidence:** +3 e2e tests; unit 742/742 and e2e 775/775, every step exit 0, 2026-12-05 14:31–14:33Z.
- **D1 extension approved (2026-12-05):** the two brute-force attempt counters.
- **W1 done:**
  - conformance test (unit, 3; 76 multi-write methods, no violations);
  - failure-injection e2e `transaction-atomicity` (6 classes);
  - mutations TA1–TA6 caught by both.
- **W2 done (TD-24 closed):** e2e `worker-chaos`. A real processor in a child process is killed with SIGKILL and recovered by a second worker; a redelivery after commit is skipped. Mutations MW2a and MW2b caught.
- **W3 done:** it confirmed a defect (TD-63): a stalled-out job left its extraction and document PROCESSING for good. Fixed with owner decision D4 = A, an `@OnWorkerEvent('failed')` handler calling the idempotent `markFailed`.
  - Dead-letter e2e: exhausted attempts and stall-out.
  - Unit tests for the handler and the job options.
  - Mutations MA1–MA4 caught.
  - The residual window is TD-64 (D4 B, M6.5).
- **Evidence:** see the task log (M0.5 completion W1–W3).
- **Status (owner decision, 2026-12-05): Tested.** OPS-001, NFR-002 and OPS-003 moved IP → TS; with OPS-005 (TS), every M0.5 requirement was Tested.
- **Accepted 2026-12-05 (owner: "Accept M0.5"),** on the terms of the acceptance brief ([record](../engineering/OWNER-DECISION-M0.5.md)):
  - ADR-020 to ADR-023 are Accepted (D5);
  - OPS-001, NFR-002, OPS-003 and OPS-005 are AC;
  - TD-64 is accepted as an explicitly deferred risk (M6.5);
  - TD-07, TD-21, TD-22, TD-23 and R-15 are carried open.

  M0.3 stays Implemented with its open items unchanged.

### P1 — Identity, security and consent

**M1.1 Session & API security hardening.**
- Scope: logout and revoke-all; session list; enumeration-safe register/login (R-04); `@nestjs/throttler` rate limits; helmet/CSP; CORS allow-list. (ADR-012 mobile refresh transport moved to M15.1 on 2026-12-05.)
- Files: `authentication/*`, `identity/*`, `main.ts`.
- Tests: e2e logout invalidates access, throttling 429, timing parity.
- Exit: R-03, R-04, R-05 (partial) and R-07 closed.

Status **Tested** (2026-12-05). Re-scoped with owner approval on 2026-12-05:
- IDN-036's new-device notification and security-event history moved to the new IDN-041 (M8.1).
- ADR-012 (mobile refresh transport) moved to M15.1; still OPEN, with a recommendation recorded.

All 12 assigned requirements are TS (CON-011 confirmed against existing access-control tests).

Exit-gate notes:
- "CI green" is met by the local equivalent of every CI suite. GitHub Actions has never run; that is the carried-forward M0.3 item.
- The security/privacy review is recorded in the task log.
- Session data is audited and cascades on account deletion.

Not Accepted: that needs owner review.

Delivered:
- **Sessions:** `SessionsController` and `SessionManagementService` provide logout, session list, revoke one, and revoke all/others. Revocations are serializable and audited (ADR-024).
- **Enumeration safety:** registration and login (ADR-025).
- **Rate limiting:** `src/security/` throttler and Redis storage (ADR-026).
- **HTTP hardening:** `configureApp` with helmet, no-store, CORS and `TRUST_PROXY` (ADR-027).
- **Shared setup:** `test/helpers/create-test-app.ts` now uses `configureApp`.

Evidence (2026-12-05):
- `tsc` and `nest build` OK; oxlint 0 errors and 11 pre-existing warnings.
- Unit 550/550 (was 511); e2e 489/489 across 27 files (was 465), including new `sessions`, `auth-enumeration`, `rate-limiting` and `http-security` e2e specs; pytest 65/65.
- `pnpm audit --prod`: unchanged (3, R-20).
- Mutation checks:
  - removing the dummy argon2 verification fails the timing test (2.2 ms vs 15.8 ms);
  - lowering revocation isolation to READ COMMITTED fails the refresh-vs-revoke race test 3/3.
- Live server (`node dist/main.js`, limits on):
  - headers present;
  - the 11th login for one account gets 429 with `Retry-After: 900`;
  - 158/158 log lines are JSON, with no email, password or token in them.
- Bug found and fixed during M1.1: the rate-limit storage let requests through uncounted until Redis was connected, so the first requests after boot were not limited.

API contract changes:
- `POST /auth/register` now returns `{message}` only, with the same 201 for every outcome.
- SMTP failure no longer returns 503.
- New `POST /auth/logout`, `GET /auth/sessions`, `DELETE /auth/sessions`, `DELETE /auth/sessions/:id`.
- 429 responses with `Retry-After`.
- Security and no-store headers on all responses.

**M1.2 Password recovery, MFA & account recovery.**
- Scope: reset tokens; TOTP + recovery codes; step-up MFA for share/export/delete; lost-device and compromised-account lockdown.
- Tests: e2e for each flow; abuse cases.

Status **Tested** (2026-12-05), not Accepted: that needs owner review.

Re-scoped with owner approval on 2026-12-05:
- DD-001 decided email-only for now (ADR-030); DD-002 decided TOTP-only for now (ADR-031).
- IDN-037's step-up on sharing, export and deletion moved to the new IDN-042 (M2.7, M9.1), because those routes do not exist yet.
- IDN-077's dependents part moved to the new IDN-078 (M12.6) and its staff/support-tooling part to IDN-079 (M1.4).
- IDN-030 is kept unchanged as the original source requirement (ADR-032). Its recovery part is the new IDN-080 (M1.2, TS); deactivation and closure are IDN-081 (M2.7); guardian and dependent transitions are IDN-082 (M12.6). IDN-030 now sits in M12.6 and stays IP until all three are TS.

Exit evaluation (2026-12-05):
1. **All assigned requirements meet their acceptance criteria:** met. IDN-033, IDN-034, IDN-037, IDN-070, IDN-071, IDN-072, IDN-077 and IDN-080 are all TS, each with test evidence in its status cell.
2. **CI green, no reduction in tests:** met by the local equivalent of every CI job (tests went up; none removed or weakened). GitHub Actions has never run; that is the carried-forward M0.3 item.
3. **Wiring (FND-040):** the new tables hold account-security state, not health records, so timeline and consent do not apply. Every transition is audited, and all of them cascade on account deletion (e2e `recovery-ownership`). Including account-security state in her data export belongs to DAT-003 (M2.7).
4. **Security/privacy review note:** recorded in the task log (M1.2 exit review).
5. **Traceability, risks, decisions and this tracker:** updated. `trace.py --check` passes.
- **Milestone-specific criterion** ("e2e for each flow; abuse cases"): met.

Outstanding and documented, not blocking:
- No live-server check, because the development database `femme` has not had the M1.2 migrations applied, and `backend/.env` has no `MFA_ENCRYPTION_KEY` (TD-30). Both are owner actions.
- GitHub Actions has never run.
- R-24, R-25, R-26 and TD-27 to TD-30 remain open.

Delivered:
- **Password reset** (`recovery/password-reset.service.ts`, `account-recovery.controller.ts`): 256-bit hashed single-use tokens, 30 min, newest-only; identical 202 for every address, SMTP not awaited; completion in a SERIALIZABLE transaction revokes every session; MFA accounts need a second factor (5 attempts per link); email-only reset starts a 24 h recovery hold (ADR-029).
- **TOTP MFA** (`mfa/`): RFC 6238 on `node:crypto`, AES-256-GCM-encrypted secrets, replay protection, 10 HMAC-hashed recovery codes, password-gated enrolment, sign-in challenge (`POST /auth/login/mfa`, 5 attempts), 10-failure account lock, step-up guard (ADR-028).
- **Lockdown** (`recovery/account-lockdown.service.ts`): locks sign-in until reset, revokes sessions/challenges/links, suspends owned ACTIVE shares and revokes PENDING ones under row locks, audits, emails a reset link.
- **Authorisation:** `RECOVERY_HOLD` and `PERMISSION_SUSPENDED` denials in `AccessControlService`.
- **Schema:** migrations `20261205120000_account_recovery_mfa` and `20261205121000_mfa_failure_lockout` (additive only: 4 tables, nullable columns, enum value `SUSPENDED`).
- **Config:** `MFA_ENCRYPTION_KEY` (required in production), `PASSWORD_RESET_TTL_MINUTES`, `ACCOUNT_RECOVERY_HOLD_HOURS`, `MFA_STEP_UP_WINDOW_MINUTES`; new rate-limit policies `passwordResetRequest` (per IP and per address), `passwordResetConfirm`, `mfaChallenge`, `mfaVerify`, `lockdown`.

Evidence (2026-12-05):
- `tsc` and `nest build` OK; oxlint 0 errors and the 11 pre-existing warnings.
- Unit 579/579 (was 550); e2e 522/522 across 30 files (was 489/27), including new `password-reset` (8), `mfa` (18), `account-lockdown` (5) and 2 new `rate-limiting` cases; pytest 65/65.
- Migrations replayed from empty into a scratch database: schema diff empty.
- `pnpm audit --prod`: unchanged (3, R-20). gitleaks: no findings in M1.2 files (2 pre-existing synthetic fixtures in M0.5 redaction specs).
- Mutation checks (each caught by a failing test): recovery hold removed; lockdown sign-in check removed; reset not revoking sessions; reset skipping MFA; failure counting removed; lockdown not suspending shares; both TOTP replay layers removed (each layer alone is covered by the other plus the unit spec).
- Re-scope evidence: e2e `recovery-ownership` (5) checks an ownership snapshot of every user-, owner- and recipient-linked row across all tables before and after each recovery flow; e2e `recovery-logging` (1) runs every flow through the production JSON logger at debug level and finds no secret in 19 log lines. Mutation checks: lockdown moving a share's recipient fails the snapshot test; a recovery code logged in message text fails the logging test (structured fields were already redacted centrally).
- Final run: unit 579/579; e2e 528/528 across 32 files; pytest 65/65; oxlint 0 errors and the 11 pre-existing warnings; `tsc` OK.
- Not run: a live-server check, because the development database `femme` has not had migrations applied (owner action).

API contract changes:
- `POST /auth/login` returns `200 {mfaRequired: true, mfaToken, expiresAt}` without a cookie for MFA-enrolled accounts, and `401 PASSWORD_RESET_REQUIRED` for a locked account after a correct password.
- New: `POST /auth/login/mfa`; `POST /auth/password-reset/request` (202), `/confirm`; `GET /auth/mfa`; `POST /auth/mfa/totp/setup`, `/totp/confirm`, `/step-up`, `/recovery-codes`, `/disable`; `POST /auth/lockdown`.
- Error codes in the envelope's `error` field: `MFA_REQUIRED`, `MFA_CODE_INVALID`, `MFA_TEMPORARILY_LOCKED` (429), `MFA_STEP_UP_REQUIRED` (403), `PASSWORD_INVALID`, `PASSWORD_RESET_REQUIRED`.

**M1.3 Consent bootstrap & consent centre.**
- Scope: versioned policy seed migration for all purposes (incl. planned AI/device purposes as DRAFT); admin activation endpoint (requires M1.4 role, or an interim CLI with audit); consent history API; re-consent flow; backfill + NOT NULL for `policyId`/`purposeKey` (TD-12).
- Tests: fresh-DB e2e; withdrawal effects.

Status **Tested** (2026-12-05), not Accepted: that needs owner review. FND-027 was split on 2026-12-05 (owner-approved, ADR-032): it keeps its original text and acceptance criterion as a parent in M17.1 (complete when FND-045, CON-005 and CON-006 are TS and CON-001..CON-006 are Accepted), and the derived FND-045 covers the M1.3 consent mechanism. All 11 assigned requirements are TS: CON-001, CON-002, CON-003, CON-004, CON-007, CON-041, CON-043, FND-026, FND-045, IDN-015, IDN-083.

Exit evaluation (2026-12-05):
1. **All assigned requirements meet their acceptance criteria:** met; evidence is in each status cell.
2. **CI green, no reduction in tests:** met by the local equivalent of every CI job. GitHub Actions has never run (carried-forward M0.3).
3. **Wiring (FND-040):** consent decisions and policy administration are audited. No account-deletion workflow exists yet (DAT-020, M2.7). Deleting a `User` row cascades her consent decisions and shares; audit rows survive with `actorId` set to NULL but are not anonymised (some keep her former user ID in `resourceId`, plus IP and user agent). Consent evidence therefore does not survive a raw delete in attributable form (R-29, DD-056, clarified 2026-12-05 at owner review). Including consent history in her export belongs to DAT-003 (M2.7). Timeline does not apply.
4. **Security/privacy review note:** recorded in the task log (Task M1.3).
5. **Traceability, risks, decisions and this tracker:** updated. `trace.py --check` passes.
- **Milestone-specific tests** ("fresh-DB e2e; withdrawal effects"): met (`consent-bootstrap`, `consent-enforcement`, `consent-centre`).

Re-scoped with owner approval on 2026-12-05 (ADR-032 method): CON-005 → CON-041 (M1.3) + CON-042 (M13.2); IDN-016 → IDN-083 (M1.3) + IDN-084 (M13.2); CON-006 → CON-043 (M1.3) + CON-044 (M16.1) + CON-045 (M17.1). Parents keep their original text and acceptance criteria. Decisions ADR-033 (purposes and policy governance), ADR-034 (interim CLI administration), ADR-035 (TD-12 backfill); open decision DD-055 (data derived before a withdrawal).

Delivered:
- **Registry:** `consent-purposes.ts`, 8 CURRENT + 5 PLANNED purposes; access purposes derive their consent fields from it; reserved `LEGACY_` keys.
- **Policies:** 13 DRAFT placeholder policies seeded, every one marked NOT LEGALLY REVIEWED; review attestation, legacy marker, content hash; content immutable outside DRAFT; reviewed text cannot carry placeholder markers.
- **Activation safeguards:** placeholders activate only with NODE_ENV development/test, enforced in the lifecycle service; production never serves placeholders; legacy records never activate.
- **CLI (`pnpm consent:admin`):** list, bootstrap (development/test), activate, retire, import-reviewed; allow-listed operator, reason, OS user and host on every audit row; refusals audited; `--confirm-production`.
- **Consent centre:** `GET /consent/centre` and `GET /consent/policies/:id`; states derived from `checkConsent`, the function enforcement uses.
- **Decisions:** exact text pinned by `policyContentSha256`; append-only enforced by trigger.
- **TD-12:** legacy backfill with provenance, NOT NULL, transactional migration, rollback script.

Evidence (2026-12-05):
- Unit 587/587 (was 579); e2e 555/555 across 36 files (was 528/32), including new `consent-bootstrap` (9, fresh databases), `consent-legacy-backfill` (5, scratch database through real `prisma migrate deploy`), `consent-centre` (10), `consent-enforcement` (3); the 8 existing consent/access suites pass unchanged; pytest 65/65.
- `tsc`, `nest build` OK; oxlint 0 errors and the 11 pre-existing warnings.
- Built CLI run as a real process against a fresh database: unauthorised operator refused (exit 2, audited); production bootstrap refused (exit 2); development bootstrap activated 8, left 5 DRAFT; 8 activation and 2 command audit rows.
- Mutation checks, all caught and restored byte-identical: placeholder allowed in production; production serving placeholders; PLANNED activation allowed; allow-list ignored; centre state not from enforcement; text hash not pinned; backfill inferring a purpose (newly authorises a legacy decision); append-only trigger removed.
- Migration replays from empty with an empty schema diff. A failed deploy is atomic and recovers with `migrate resolve --rolled-back` (found during M1.3: without BEGIN/COMMIT, Prisma left a partial schema — TD-31).
- Logging: consent flows at debug level log no email, password, token, filename or policy text.
- `pnpm audit --prod`: 4 (one new upstream advisory in the R-20 chain; no dependency changed). gitleaks: one false positive (a placeholder policy ID).

Outstanding, documented:
- **Production:** no active consent policy until legally reviewed text is imported and activated (R-08, owner/legal).
- **Dev database `femme`:** not migrated (owner authorisation required).
- **GitHub Actions:** never run (M0.3).
- **Open decisions:** DD-055 (derived data after withdrawal) and R-27 (lawful basis for core processing).

**M1.4 RBAC, staff access & audit review.**
- Transition from M1.3 (ADR-034): replace the interim `consent:admin` CLI with staff-authorised, MFA-protected consent-policy administration that calls `ConsentPolicyAdministrationService`; satisfy IDN-079; then retire the CLI or limit it to audited break-glass.
- Scope: staff roles; staff MFA mandatory; break-glass with reason/expiry; audit search API; meta-audit.
- Tests: role matrix tests; break-glass expiry.

Status **Tested** (2026-12-05), not Accepted: that needs owner review.

Decisions: owner D1–D5 (2026-12-05); ADR-036 (staff identity), ADR-037 (permissions and role administration), ADR-038 (break-glass: ordinary two-person and emergency self-initiated), ADR-039 (audit review and integrity), ADR-040 (consent administration via staff API) — recorded as Proposed for owner review.

Re-scoped with owner approval (D5, ADR-032 method): GOV-019 → GOV-025 (M1.4) + GOV-026 (M6.3, weekly reviews performed); SEC-042 → SEC-043 (M1.4) + SEC-044 (M6.3, quarterly reviews performed). D4: break-glass in her access history is CON-046 (M9.1); notification is NOT-014 (M8.1). SEC-040 was split on 2026-12-05 at owner review instead of reading its GOV-019 reference as met: SEC-045 (M1.4) covers the auditing; SEC-046 (M6.3) covers the operating review of that audit (= GOV-026); SEC-040 stays the parent in M6.3.

All 9 assigned requirements are TS: CON-040, GOV-001, GOV-002, GOV-014, GOV-025, IDN-079, SEC-003, SEC-043, SEC-045.

Exit evaluation:
1. **Assigned requirements:** all TS, with evidence in each status cell.
2. **CI:** green by the local equivalent; tests increased and none were weakened (three existing tests were updated for intended changes: the audit insert shape, the consent-CLI `--emergency` rule, and the rate-limiting suite gained a case). GitHub Actions has never run.
3. **Wiring:** every new record and action is audited. Staff evidence RESTRICTs raw deletion (TD-36, DD-056). Export, timeline and consent do not apply to staff records.
4. **Security/privacy review:** recorded in the task log.
5. **Records:** updated; `trace.py --check` passes.
- **Milestone tests** ("role matrix tests; break-glass expiry"): met.

Evidence (2026-12-05):
- Unit 600/600 (was 588); e2e 592/592 across 40 files (was 555/36), including new `staff-auth` (9), `staff-rbac` (10, with a role × route matrix generated from the live route table), `break-glass` (13), `audit-review` (4), and a staff-login case in `rate-limiting`. pytest 65/65 (no Python change).
- `tsc` and `nest build` OK; oxlint 0 errors and the 11 pre-existing warnings.
- 10 mutation checks, all caught after one test was added: expired grants authorising; no grant row lock (caught by the concurrent-count test added during M1.4); grant used by another staff member; revoked staff sessions accepted; routes without a declared permission allowed; token type unchecked; no meta-audit; last-admin protection removed; staff sign-in without a valid code.
- Live checks:
  - built staff CLI against a fresh database: unauthorised operator refused (exit 2, audited); first admin created as an invitation only; second bootstrap refused;
  - built server: readiness 200; staff routes 401 without a token and with a patient-signed token; generic sign-in failure; 203/203 log lines JSON;
  - production boot without `STAFF_JWT_SECRET` refused (exit 1).
- Migration replays from empty with an empty schema diff; the rollback script is verified.
- gitleaks: no findings in M1.4 files. `pnpm audit --prod`: unchanged (4, R-20).
- A hardening found during M1.4: the patient `authorize()` denial audit failed on an actor that is not a patient account; it now records the denial with the claimed actor.

Outstanding, documented:
- No live check against the development database (not migrated).
- GitHub Actions never run.
- R-30, R-31, R-29 (updated), TD-34 to TD-37.

Test-integrity re-verification (2026-12-05, TD-56): the database-error assertions in `audit-review`, `break-glass` and `staff-rbac` now check the database's own message. The audit, grant, access-review and role-assignment guards and the 6 grant CHECK constraints were each mutated alone and all caught; the status is unchanged.

**M1.5 Health profile & preferences completion.**
- Scope: typed allergies, medical history, reproductive history, family history, lifestyle, goals, milestones, preferences; migration from JSON with zero loss.
- Tests: migration test on fixture data.
- Design: [M1.5-PLAN](../engineering/M1.5-PLAN.md), **frozen 2026-12-05** by owner instruction (SHA-256 at freeze `0a0f08fe5ebea6d3d3c199da12a7af2490291ea78540334c9ae8a43db478980b`). Later changes only as owner-approved amendments in its §12. Amendment 1 (2026-12-05, timezone identifiers) recorded; SHA-256 after amendment 1 `483990bc00cf941aab6896be2ebed3a30ec136ccd3b120e2e67c49c7663120b2`. Amendment 2 (2026-12-05, history exclusion and profile deletion) recorded; SHA-256 after amendment 2 `30660d40b626b03433cd86fb2fc2819ff3623ca0432eaf602b485286d6972c3c`. Amendment 3 (2026-12-05, medical-history assertion scope, option A) recorded; SHA-256 after amendment 3 `01e2f9c71e77d251df98f19a5bd5d50477ef6cfaec0d58f3f1d86ec93a049e4f`. Amendment 4 (2026-12-05, validation limits, assertion PUT provenance, Prisma database safety) recorded; SHA-256 after amendment 4 `5982735616d822b59aa1d24e178ce28b72133fbb4f8c054200b46c8efb00d61c`. Amendment 5 (2026-12-05, revision history of once-categorised events, TD-61) recorded; SHA-256 after amendment 5 `9eb8f55c7aadedf7c25bfa9086daf458cdc6da5fdd9443af168d77993a4e9cc5`. Status **Accepted** (2026-12-05, owner; [acceptance record](../engineering/OWNER-DECISION-M1.5.md#1-owner-decision-acceptance-2026-12-05)). Stages A, B and C delivered; all 16 M1.5 requirements AC; ADR-045..ADR-050 Accepted; R-20 and R-32 (runtime image unverified, ME5) accepted as explicitly deferred risks. Not committed (separate approval). ADR-045..ADR-050 Proposed. Plan §9 recorded in the product tables on 2026-12-05 (owner approval): splits IDN-007 → IDN-090/091, IDN-013 → IDN-085/086, IDN-014 → IDN-087/088/089, HDF-017 → HDF-028/029; IDN-002, IDN-005, IDN-006, IDN-018 corrected TS → IP. Prerequisites met: M2.1 and M2.2 were Accepted on 2026-12-05. **Implementation still requires the owner's separate, explicit authorisation.** Requirement splits and status corrections are recorded only on approval.

Stage A evidence (2026-12-05; implementation authorised by the owner):
- **Scopes and AND authorisation (ADR-047):**
  - `ALLERGIES`, `FAMILY_HISTORY` and `LIFESTYLE` scopes;
  - `requiredScopes` with every-scope semantics on both the share and break-glass paths, with missing scopes audited (unit `access-control.service.spec` +16; e2e `break-glass` +1).
- **Data-use registry (ADR-050):** lifestyle is default-deny for every processing purpose, the owner included.
- **Partial dates (ADR-046):** `partial-date.ts` (unit 20; identical results under the UTC, Asia/Kolkata, Pacific/Kiritimati and America/New_York process zones). Plan amendment 1 covers timezone identifiers.
- **Migration `20261205170000_profile_foundation`, with rollback:**
  - profile provenance and revisions; civil birth date;
  - frozen legacy columns, excluded from revision snapshots;
  - `UserPreferences` and `NotificationPreference` (timezone and language copied);
  - `ProfileLegacyData` (value, hash and kind verified in the migration; immutable; owner-only).
  
  Validated on femme_test and scratch databases only.
- **APIs:**
  - profile `GET/PUT/DELETE /health/profile/me` (AccessControlService, AuditService, revisions);
  - preferences; legacy-data list, review and delete (owner-only).
- **Tests:**
  - unit 660/660 (was 621); e2e 697/697 across 48 files (was 673/46);
  - new e2e `health-profile` (15) and `profile-foundation-migration` (6); pytest 65/65;
  - `tsc` (CI config) clean, build OK, oxlint 0 errors / 11 warnings, gitleaks clean on changed files, `trace.py --check` passes.
- **Mutation checks: 14 caught, 1 equivalent.**
  - Caught: AND→OR on both paths; data-use ignored; legacy field leaked; profile read without authorisation; invalid zone accepted; conflicting offset accepted; default zone substituted; first-of-period serialised; legacy columns copied into history; a legacy column unfrozen; review flag settable; migration skipping `{}`.
  - Equivalent: removing the guard's content check is still refused by the hash CHECK constraint.
- **Requirements:** IDN-002 and IDN-087 → TS; HDF-028, FND-047, HDF-015 → IP.
- **Post-review remediation (2026-12-05, owner decisions):**
  - ADR-052 amends ADR-043 (history exclusion);
  - the profile delete route was removed, with a temporary HDF-025 exemption (DD-057, TD-55);
  - the test-integrity fix (TD-56): 45 database-error assertions in 8 files now check the database's own message, and a direct test shows the hash constraint alone refuses legacy content changes;
  - affected M1.4, M2.1, M2.2 and M1.5 suites re-run.
- **Not committed.** Next: stage B (typed sections), on the owner's instruction.

Stage B evidence (2026-12-05; started on the owner's instruction):
- **Typed sections (plan §3.3–3.8):** `ReproductiveHistory`, `Pregnancy`, `ContraceptionPeriod`, `Allergy`, `FamilyHistoryEntry`, `LifestyleProfile`, `HealthGoal`, `ProfileSectionAssertion`; each with the provenance CHECK and guard; the seven editable tables with revision capture and cleanup; `RevisionReason.ASSESSMENT_RECORDED`.
- **Migration `20261205180000_profile_sections`, with rollback:** additive only (existing rows unchanged); atomic failure and `migrate resolve` recovery; rollback restores the revision-reason enum and is refused once section data exists; validated on femme_test and scratch databases only (`profile-sections-migration`, 4 tests). Schema diff against femme_test empty.
- **Database rules:** partial-date CHECKs (aligned start, no reversed ranges); at most one ongoing pregnancy, one current period per method, one active allergy per normalised substance, one active goal per key or normalised custom text, one active assertion per section (partial unique indexes); guards for pregnancy reopening and outcome changes, contraception reopening, the allergy assessment model, goal lifecycle and database-set transition times, append-only assertions superseded in the same transaction by contradicting entries, including those written by the conditions and events modules; owner-scoped medication links (composite foreign key, `ON DELETE SET NULL ("medicationId")`).
- **API:** `/health/profile/me/...` per section, `/health/profile/me/sections/:section/assertion`, and read-only `/health/profile/shared/:ownerId/...` under each section's own scope; goals owner-only; every read and write through `AccessControlService`; audit metadata content-free.
- **Tests:**
  - unit 681/681 (was 660); e2e 736/736 across 50 files (was 698/48);
  - new e2e `profile-sections` (20) and `profile-sections-migration` (4); `record-revisions` +7 section cases; new unit `profile-sections.service.spec`;
  - pytest 65/65, ruff clean; `tsc` (CI config) clean, build OK, oxlint 0 errors / 11 warnings; gitleaks clean on the 53 changed files; `trace.py --check` passes.
- **Mutation checks: 39 caught, 0 surviving.**
  - Database functions (17): pregnancy reopening and outcome change; contraception reopening; allergy assertion immutability, patient-recorded clinician assessment, assessment removal, assessment only by action, re-assessment date; goal key, transitions, transition times, initial status; contradicting "none known"; append-only; previous assertion replaced; entry supersedes; contradicting-entry lookup.
  - Constraints and indexes (11): `Pregnancy_mixed_plurality`, `Pregnancy_ongoing_has_no_end`, `Pregnancy_basis_stated_in_m15`, `Allergy_refuted_has_no_status`, `Allergy_medicationId_userId_fkey` and six partial unique indexes.
  - Code (11): pregnancy outcome conflict; goals shareable in the service and in the router; scopes of allergies, pregnancies, contraception, family history and lifestyle; the medical-history assertion scope; refuted allergies shown by default; lifestyle opened to a processing purpose.
  - 12 mutants survived the first run because the API refused first; direct database and scope tests were added, and all 12 are now caught.
- **Requirements:** IDN-009, IDN-085, IDN-090 and FND-047 → TS. IDN-004, IDN-008, HDF-015 and HDF-028 stay IP (remaining scope in stage C).
- **Found and fixed in stage B code before submission:** section-assertion responses carried no provenance (FND-047); found by the new FND-047 test.
- **Process incident:** one read-only `prisma migrate diff` introspected the development database because `DATABASE_URL` wasn't set (TD-57). Nothing was written or applied; the check was repeated against femme_test.
- **Scoped to stage C:** plan §3.1 (partial dates on conditions and events, `HOSPITAL_ADMISSION`, the gynaecological/obstetric category, AND scopes on those shared records), the overview, completeness and the timeline.
- **Not committed.** M1.5 is not Accepted. Next: stage C, on the owner's instruction.

Pre-stage-C review (2026-12-05, owner instruction; no stage C work):
- **TD-57:** investigated (one read-only command reached the development database; none wrote) and mitigated with the guarded `npm run schema:diff:test` (scripts/schema-diff.mjs; `femme_test` only, no `.env` fallback).
- **Plurality:** the 1–8 limit was not in the plan (§3.5: nullable, ≥ 1) and was removed from the DTO and the `Pregnancy_plurality` CHECK; the only upper bound is the int4 storage limit. The migration was corrected in place (uncommitted; re-applied to femme_test through its rollback); mutation checks for both layers caught.
- **Tests added:** plurality without an upper limit, future section dates refused, single-section deletion never restores an assertion and removes only her own row.
- **Results:** unit 696/696; e2e 739/739 across 50 files; `tsc` clean, build OK, oxlint 0 errors / 11 warnings; pytest 65/65, ruff clean; guarded schema diff empty; gitleaks clean on 59 changed files; `trace.py --check` passes.
- **Goal revision history (fixed 2026-12-05, owner approval):** a PROFILE share could read `GET /health/records/goals/:id/revisions`, including the goal key. The registry now marks `HealthGoal` `ownerOnly`, and the revision history refuses every actor but the owner before access control (404, as for a missing record). A conformance test ties `ownerOnly` to the unshared section definitions, and an e2e test checks that a share holding every scope gets 404. 4 mutation checks caught. Break-glass can't reach this route (share path only). Unit 697/697; e2e 740/740 across 50 files; `tsc` clean, build OK, oxlint 0 errors / 11 warnings; pytest 65/65, ruff clean; guarded schema diff empty; gitleaks clean; `trace.py --check` passes.
- **Medical-history assertion scope (plan amendment 3, owner decision option A, 2026-12-05):** read only with `CONDITIONS` AND `HEALTH_TIMELINE` AND `REPRODUCTIVE_HEALTH` (was `CONDITIONS` alone). Evidence:
  - e2e: each scope missing alone gives 404; the stage B `CONDITIONS`-only reader no longer sees it; a reader with all three can read the entry that supersedes it;
  - unit: assertions embedded in section responses need only that section's scope;
  - 4 mutation checks caught.
  
  Unit 699/699; e2e 741/741 across 50 files; `tsc` clean, build OK, oxlint 0 errors / 11 warnings; pytest 65/65, ruff clean; guarded schema diff empty; gitleaks clean.
- **Closing decisions (plan amendment 4, ADR-053, owner approval 2026-12-05):**
  - **Validation limits:** gestation weeks ≥ 1 and onset age ≥ 0 with only the integer storage bound; sleep 0–24 h in half-hour steps (a duration within one day); every text limit documented per field, refused when exceeded, never truncated; the database minimum for `relativeDetail` added. The migration was corrected in place (uncommitted), rolled back and re-applied on femme_test.
  - **Assertion PUT provenance:** `PUT` returns the persisted row, serialised the same way as `GET`, with full provenance.
  - **Prisma database guard:** no `.env` fallback for any Prisma command; fails closed without an explicit, approved database; never prints credentials; developer workflow in `backend/README.md`.
  - **Tests:** 7 new e2e (limits, text at and over every limit, database CHECKs, PUT provenance) and 27 new unit/CLI guard tests. 18 mutation checks caught: 6 limit rules in the DTO and the database, silent truncation, 2 provenance, 6 guard, 3 more database checks.
  - **Results:** unit 726/726; e2e 746/746 across 50 files, including every scratch-database migration suite; `tsc` clean, build OK, oxlint 0 errors / 11 warnings; pytest 65/65, ruff clean; `prisma generate` runs without a database; guarded schema diff empty; gitleaks clean on 67 changed files; `trace.py --check` passes.
  - **Test environment:** femme_test was recreated as CI does after 1,052 accumulated staff accounts exceeded the access-review limit of 1,000 findings (TD-58).
- **No open stage B decisions remain.**
- **TD-58 cleanup (test-only, owner approval 2026-12-05):**
  - staff e2e suites remove the staff accounts they create in teardown, even after a failure, and touch nothing they did not create;
  - evidence: e2e `staff-cleanup` (3), 6 mutation checks caught;
  - femme_test was rebuilt with the CI steps; staff accounts stayed at 0 after two consecutive full runs;
  - unit 726/726; e2e 749/749 across 51 files (twice); `tsc` clean, build OK, oxlint 0 errors / 11 warnings; pytest 65/65, ruff clean; guarded schema diff empty; gitleaks clean on 73 changed files; `trace.py --check` passes.

**Stage B closed (2026-12-05, owner instruction).** Typed sections, the pre-stage-C review, plan amendments 3 and 4, ADR-053 and TD-57/TD-58 are complete and verified. Requirements stay as recorded: IDN-009, IDN-085, IDN-090 and FND-047 are TS; IDN-004, IDN-008, HDF-015 and HDF-028 stay IP pending stage C. M1.5 remains **In progress, not Accepted**. Stage C (overview, completeness, timeline and the §3.1 shared-record changes) waits for the owner's instruction. Not committed.

Stage C evidence (2026-12-05; authorised by the owner; plan hash at start `5982735616d8…61c`, unchanged):
- **Migration `20261205190000_shared_record_dates`, with rollback:**
  - partial dates on `MedicalCondition` (diagnosed, resolved) and `HealthEvent` (occurred, optional end), with capture zone and source;
  - `HOSPITAL_ADMISSION`; category `GYNAECOLOGICAL`/`OBSTETRIC`;
  - existing instants become DATETIME/NOT_CAPTURED, unmoved and without revisions;
  - database CHECKs (precision columns, alignment, certain reversal, end only for admissions and treatments) and a capture trigger: the zone is immutable for the same instant, and a new instant without new context is NOT_CAPTURED;
  - an admission supersedes a medical-history NONE_KNOWN.

  Validated on femme_test and scratch databases (`shared-record-dates-migration`, 4 tests: failure and recovery, backfill, rollback and re-apply, five refusal cases including revision snapshots). The earlier migration suites pass through the new rollback. Guarded schema diff empty.
- **APIs:**
  - events and conditions accept partial dates (`occurredOn`, `endedOn`, `diagnosedOn`, `resolvedOn`) or the legacy instants with an offset; `*At` is filled only for DATETIME;
  - a categorised event needs HEALTH_TIMELINE AND REPRODUCTIVE_HEALTH, derived from the stored row, for reads and revision history (registry `rowScopes`);
  - timeline: DAY instead of DATE (OD-6), `date` object, `occurredAt` only for instants, sort start 00:00 UTC with finer precision first, widest-range filters with CERTAIN/POSSIBLE, `GET /health/timeline/undated` and `undatedCount`, cursor version 2;
  - `GET /health/profile/me/overview` and `/me/medical-history` (owner-only, canonical records, literal condition status, exact-status filter);
  - completeness: per-section state with optional family history and lifestyle.
- **Tests:**
  - unit 741/741 (was 726); e2e 769/769 across 53 files (was 749/51);
  - new e2e `shared-record-dates` (17) and `shared-record-dates-migration` (4); new unit `record-dates` (9), registry conformance (+4), events/conditions specs updated for the approved response and scope changes (+2);
  - identical results under TZ=UTC, Asia/Kolkata, Pacific/Kiritimati and America/New_York;
  - `tsc` clean, build OK, oxlint 0 errors / 11 warnings, pytest 65/65, ruff clean, gitleaks clean on 28 changed files, `trace.py --check` passes, staff accounts left 0.
  - `pnpm audit --prod` still fails on R-20 (Prisma-tooling and `argon2` → `cross-env` → `cross-spawn`, `effect`), with one newly published advisory; no dependency changed in M1.5. This is the carried-forward M0.3 caveat.
- **Mutation checks: 28 caught, 0 surviving.**
  - Code (17): AND scope dropped; revision row scopes ignored; default zone substituted; legacy request zone ignored; first-of-period serialised; timeline serialising a period's sort key; dateMatch always CERTAIN; UNKNOWN on dated pages; precision tie-break removed; widest range ignored; INACTIVE grouped as resolved; optional sections counted; a negative inferred; end allowed on any type; reversal check removed; capture-zone check removed; appointments in medical history.
  - Database (11): legacy writer keeping an old zone; zone immutability off; legacy insert not DATETIME; admission not superseding; admission not contradicting; six constraints dropped.
  - K4 survived the first run and is caught after a new test.
- **Requirements:** IDN-001, IDN-003, IDN-004, IDN-005, IDN-006, IDN-008, IDN-018, HDF-015, HDF-028 → TS; parent HDF-001 → TS (HDF-014 and HDF-015 TS). All 16 M1.5 requirements are TS.
- **Not committed.** M1.5 remains In progress until the owner's acceptance review.

Acceptance audit and remediation (2026-12-05, owner-approved items 1–3, 5 and 6; tests and documentation only; no application code, schema or migration changed):
- **Audit verdict before remediation:** not ready (missing evidence ME1–ME5, a plan gap and documentation items).
- **ME2:** new e2e for the medical-history view: literal status and exact-status filter, events unaffected. Mutation K11 is caught by this test alone.
- **ME3:** new e2e showing the database refuses misaligned MONTH and YEAR values (conditions, events, pregnancy). Mutation Y1 (YEAR month check dropped) caught.
- **ME1:** the §4.6 mutations "interpretation uses the preference zone" (event read and timeline) and "impute the midpoint" (timeline sort key, response instant, `PartialDate` sort key) are all caught. The `PartialDate` sort-key mutant survived until a new unit test pinned MONTH and YEAR to their period start.
- **ME4, final verification with exit codes** (log `final-verification.log`, 2026-12-05 11:46–11:48Z): every step exited 0.
  - unit 742/742; e2e 771/771 across 53 files;
  - `tsc` clean; build; oxlint 11 warnings, 0 errors;
  - guarded schema diff empty; ruff clean; pytest 65/65;
  - `trace.py --check` passes; gitleaks clean on 37 files; staff accounts left 0.
- **Documentation:**
  - API contract [docs/api/M1.5-PROFILE-AND-DATES.md](../api/M1.5-PROFILE-AND-DATES.md) (TD-59);
  - ADR-045 to ADR-050 marked implemented, acceptance pending;
  - TD-61 records the open revision-history question for once-categorised events; resolved by plan amendment 5 (see below).
- **TD-61, plan amendment 5 (owner-approved 2026-12-05):** the revision history of an event whose row or any snapshot was ever categorised needs HEALTH_TIMELINE AND REPRODUCTIVE_HEALTH.
  - Implemented in `record-revisions.service.ts`; new e2e in `shared-record-dates`; the mutation checking only the current row is caught.
  - Final verification results are in the task log entry for this change.
- **Still open for the owner:**
  - ME5, the runtime image contents (M0.3 caveat);
  - R-20 carried forward;
  - the TD-56 formatting nit.

**M1.6 Adaptive onboarding.**
- Scope: journey selection API, module enablement, cold-start defaults (PAH-041).
- Tests: e2e per journey.

Plan: [M1.6-PLAN](../engineering/M1.6-PLAN.md), approved and frozen 2026-12-05 (owner decisions D1–D12). Results and verification: [M1.6-RESULTS](../engineering/M1.6-RESULTS.md). Plan hash chain:
- frozen v0 `dff678763219b699e21424b376124e1f60efbb4f2d46ff12c491b8c8e3a5b3fc`, kept verbatim as [M1.6-PLAN.v0-frozen.md](../engineering/M1.6-PLAN.v0-frozen.md);
- after amendment 1 (editorial, from D11; **confirmed by the owner 2026-12-06**) `46b49e810b973c4f7bd5fe517cf450df8482f2ba53d0907e543555080729fdb9`;
- after amendment 2 (module origin derived, not stored; **approved by the owner 2026-12-06**), the approved current plan: `f627d8ea7a1b32d58bab36ba54a3428e2264409dd6b71ac16cb7b041b9db29eb`.

- **Splits recorded (D4, D11):** M1.6 holds IDN-020, IDN-092, IDN-094, IDN-096, PAH-051 and PAH-053.
- **Implemented** (results record):
  - journey catalogue and module registry v1, and the pure module-state rule;
  - migration `20261206100000_onboarding` with rollback;
  - onboarding and module APIs; OpenAPI regenerated;
  - e2e `onboarding` (28) and `onboarding-migration` (4); unit `module-state` (10); 20 mutation checks caught.
- **Evidence (2026-12-06 04:07–04:11Z, every step exit 0; code-tree fingerprint `1d85b5588e7d1e78cf399be73b38ca39d9c0dc03c75ef1760d59d405bfee1209`):**

  | Check | Result |
  |---|---|
  | Unit | 788/788 |
  | e2e | 852/852 (59 files) |
  | `tsc` | clean |
  | Build | OK |
  | OpenAPI check | up to date |
  | oxlint | 0 errors / 11 warnings |
  | Guarded schema diff | empty |
  | ruff / pytest | clean / 70/70 |
  | `trace.py --check` | passes (966 requirements) |
  | gitleaks | clean |
- **Owner decisions 2026-12-06:** amendments 1 and 2 approved; ADR-056 approved as written (status stays Proposed until M1.6 is accepted); catalogue v1 keeps titles only (no descriptions).
- **Status moved 2026-12-06 (owner: "M1.6 closure", on the earlier instruction to move it if the evidence held): Tested.** IDN-020, IDN-092, IDN-094, IDN-096, PAH-051 and PAH-053 PL to TS (evidence on each row). Closure evidence: the M1.6 suites re-run (e2e 28 + 4, unit), **all 20 mutants re-caught independently**, independent probes (owner-only access, unauthenticated and staff tokens refused, router not capturing the module routes, consent reported and never granted, content-free audit, concurrency, hostile input, nothing gated on onboarding, deletion with the account), full verification at the same fingerprint. The earlier "1 failed task" could not be identified from the session tools; no M1.6 evidence depends on any task and all of it was re-established. **Not Accepted;** ADR-056 stays Proposed until the owner accepts M1.6.

### P2 — Health data foundation and data rights

**M2.1 Provenance & verification taxonomy.**
- Scope: provenance class + channel on all record types; API exposure.
- Files: schema + all record modules.
- Tests: per-record provenance assertions.

Status **Accepted** (2026-12-05, owner; [acceptance record](../engineering/OWNER-DECISION-M2.1-M2.2.md#10-owner-decision-acceptance-2026-12-05)). Tested 2026-12-05. Owner decisions P1–P4 (2026-12-05); ADR-041 (provenance taxonomy and input channel) and ADR-042 (health-record registry and exposure) are recorded as Proposed.

Re-scoped with owner approval (P4, ADR-032 method): HDF-001 → HDF-014 (M2.1) + HDF-015 (M1.5); HDF-003 → HDF-016 (M2.1) + HDF-017 (M2.3); HDF-004 → HDF-018 (M2.1) + HDF-019 (M16.1); HDF-010 → HDF-023 (M2.1) + HDF-024 (M9.2); FND-029 → FND-046 (M2.1) + FND-047 (M1.5). All 10 assigned requirements are TS: FND-046, HDF-002, HDF-005, HDF-007, HDF-014, HDF-016, HDF-018, HDF-023, HDF-060, HDF-062.

Acceptance evidence:
- **Provenance class on every record type:** 13 health tables carry `source`, `verification` and `inputChannel` (NOT NULL, no defaults, CHECK, guard trigger), including medication schedules, cycle predictions and documents (new). The class is derived, never stored, and invalid pairs are refused, never defaulted.
- **Channel on every record type:** set only by server workflows; clients cannot set or overwrite it (every create and update route answers 400; the database keeps source and channel immutable).
- **API exposure:** a `provenance` object on every record response, shared read and timeline row; extracted evidence is labelled separately from verification.
- **Per-record assertions:** e2e for all 13 types (form entries, document upload, prediction, confirmed lab result with links).
- **Conformance:** every table classified; live schema checked; the database mapping equals the code mapping for all 720 combinations; only registered services write health tables.

Exit evaluation:
1. **Assigned requirements:** all TS.
2. **CI:** green by the local equivalent; tests increased. Existing tests changed only to give direct-insert fixtures the provenance of the workflow they stand in for (required once defaults were removed); no assertion was weakened.
   - **Owner decision (2026-12-05), CI substitute for this milestone's acceptance:** local runs are accepted in place of CI ([decision record](../engineering/OWNER-DECISION-M2.1-M2.2.md#6-owner-decision-ci-substitute-2026-12-05)). Every CI job that can run locally passes, including the exact CI type-check (`tsc -p tsconfig.json`, TD-45 fixed) and gitleaks over history and the working tree. Recorded exceptions: the backend image build (never built; network) and dependency-audit (fails on R-20). The earlier wording above overstated the type-check before TD-45 was fixed.
3. **Wiring:** provenance is in the timeline. Export and deletion belong to M2.7 (TD-38). Changes to provenance are guarded rather than audited, because they are refused.
4. **Security/privacy review:** recorded in the task log.
5. **Records:** updated; `trace.py --check` passes.
- **Milestone tests** ("per-record provenance assertions"): met.

Evidence (2026-12-05):
- Unit 616/616 (was 600); e2e 607/607 across 42 files (was 592/40), including new `provenance` (11) and `provenance-migration` (4); pytest 65/65.
- `tsc` and `nest build` OK; oxlint 0 errors and the 11 pre-existing warnings; gitleaks clean on M2.1 files; `pnpm audit --prod` unchanged (4, R-20).
- 6 mutation checks, all caught: code mapping drifting from the database; the interceptor defaulting an invalid pair; a health table missing from the registry; the migration guessing FORM for history; pending evidence treated as confirmed; a service setting its own channel.
- Migration: replays from empty with an empty schema diff. On realistic pre-M2.1 rows a failed deploy applied nothing and recovered with `migrate resolve`; backfill only where proven; rollback restores the previous schema and refuses once a live channel exists.
- A defect found and fixed during M2.1: the first guard trigger referenced lab-result columns on every table, failing all inserts; the link rule now has its own lab-result trigger.

Carried forward from M0.3 (still Implemented, not Tested):
- the GitHub Actions workflow has never run (no remote);
- the backend Docker image has never been built (registry access from Docker on this network);
- `dependency-audit` fails until R-20 is resolved.

None is reopened here, and none blocks M2.1's own criteria beyond the standing "CI green by local equivalent" note.

Outstanding: no live check against the development database (not migrated); TD-38, TD-39, TD-40.

Test-integrity re-verification (2026-12-05, TD-56): the database-error assertions in this milestone's suites now check the database's own message. Each guard was mutated alone and all were caught; no acceptance failure was found and the status is unchanged.

Acceptance review (2026-12-05, [record](../engineering/ACCEPTANCE-REVIEW-M2.1-M2.2.md)): one HDF-023 defect was found and fixed (timeline schedule rows showed the medication's provenance, TD-44), with a new e2e test and mutation checks. Re-verified: unit 621/621, e2e 673/673. Ready for owner acceptance, subject to the decisions in the review §3.

**M2.2 Correction history & record revisions.**
- Scope: revision tables or a generic `RecordRevision`; `Measurement.updatedAt`; paired BP; corrected markers.
- Tests: revision per update for every record type.

Status **Accepted** (2026-12-05, owner; [acceptance record](../engineering/OWNER-DECISION-M2.1-M2.2.md#10-owner-decision-acceptance-2026-12-05)), with TD-54 (provisional blood-pressure entry limits, ADR-051 held for clinical review CR-001) carried as an open condition. Tested 2026-12-05. First recorded as Implemented because HDF-020 included "UI shows corrected"; on the owner's decision (2026-12-05) HDF-020 was split, and M2.2 now carries only its API half. Owner decisions 1–6 and refinements A–F (2026-12-05); ADR-043 (record revisions) and ADR-044 (blood-pressure pairing) are recorded as Proposed.

Reconciled scope (owner decisions 4 and 6 and the HDF-020 decision, ADR-032 method):
- IDN-003 moved entirely to M1.5.
- HDF-013 split: HDF-013 stays as the parent (retention and legal hold, M2.7); HDF-025 (update, delete and deletion audit) is M2.2.
- HDF-020 split: HDF-020 stays as the parent (M2.5); HDF-026 (prior state, actor, reason and the API marker) is M2.2; HDF-027 (visible marker in the UI) goes to M2.5 with TML-018.

All 6 assigned requirements are TS: HDF-006, HDF-021, HDF-025, HDF-026, HDF-041, MED-040.

Acceptance evidence:
- **Revision history for all record types:**
  - All 11 editable health tables carry `revision`, `lastCorrectedAt` and `revisionBaselineLegacy`, with a BEFORE UPDATE capture trigger and an AFTER DELETE cleanup trigger.
  - Each patient edit through each type's real route writes exactly one prior-state `RecordRevision` (actor, workflow, reason, changed fields) in the same statement; e2e `record-revisions`, one case per type, checked against the registry.
  - Documents, predictions and extraction evidence are not editable in place; the registry records why.
- **Integrity (refinements A, B, D):**
  - Updates without a context are refused, as are IMPORT/AI actors, impersonation and undeclared workflows.
  - The context is transaction-local (not reused by pooled connections).
  - Revisions cannot be inserted, updated or deleted directly.
  - Concurrent edits produce consecutive revisions; a stale `expectedRevision` answers 409.
  - Status changes are STATUS_CHANGE, never corrections.
  - Deletion removes the record and its revisions (also on account deletion), leaving a content-free audit event and no orphans.
  - A foreign-key link removal is a SYSTEM revision that keeps the removed link.
- **Markers (refinement E):**
  - `revision`, `edited`, `corrected` and `lastCorrectedAt` appear on every editable record response and timeline row, plus `GET /health/records/:type/:id/revisions`.
  - `corrected` means a stated correction; `edited` means any previous revision.
  - Legacy rows start at a flagged baseline; nothing was invented.
- **Blood pressure (refinement C, ADR-044):**
  - Paired create/read/correct/delete routes; standalone components refused (400).
  - The pairing is immutable, and a deferred trigger keeps each pair whole.
  - Legacy rows paired only on exact matches; nine non-matching fixture rows kept unchanged and flagged; no row merged or deleted (scratch-DB migration test).
- **Lab results (refinement F):** correction and deletion routes.
  - Correction keeps provenance, verification, document and observation links, metadata and the extracted evidence and review history.
  - The database refuses patient edits that confer clinician verification or change links.
  - After deletion the observation evidence remains and reports `REMOVED`.
- **New delete route:** dose entries (HDF-025).

Exit evaluation:
1. **Assigned requirements:** all TS.
2. **CI:** green by the local equivalent; tests increased.
   - **Owner decision (2026-12-05), CI substitute for this milestone's acceptance:** local runs are accepted in place of CI ([decision record](../engineering/OWNER-DECISION-M2.1-M2.2.md#6-owner-decision-ci-substitute-2026-12-05)). Every CI job that can run locally passes, including the exact CI type-check (`tsc -p tsconfig.json`, TD-45 fixed) and gitleaks over history and the working tree. Recorded exceptions: the backend image build (never built; network) and dependency-audit (fails on R-20). The earlier wording above overstated the type-check before TD-45 was fixed.
   - Existing tests changed because approved behaviour changed:
     - standalone-BP cases moved to the paired workflow (e2e and unit);
     - "no dose deletion endpoint" replaced by owner-only deletion;
     - two direct-update fixtures now carry a revision context;
     - the provenance test now asserts that a patient edit cannot confer clinician verification.
   - The M2.1 migration test now rolls back later migrations first.
   - No assertion was weakened.
   - Unit update specs now also assert the revision context.
3. **Wiring:**
   - Timeline carries the revision marker; deletion and audit are covered.
   - Revision history is read with the record's own consent/permission scope.
   - Export and retention belong to M2.7 (TD-42).
4. **Security/privacy review:** recorded in the task log.
5. **Records:** updated; `trace.py --check` passes.
- **Milestone tests** ("revision per update for every record type"): met.

Evidence (2026-12-05):
- Unit 621/621 (was 616); e2e 671/671 across 46 files (was 607/42), including new `record-revisions` (37), `record-revisions-migration` (8), `laboratory-results` (8), `treatment-history` (1) and 10 new blood-pressure cases in `measurements`; pytest 65/65.
- `tsc` (build config) and `nest build` OK; oxlint 0 errors and the 11 pre-existing warnings; gitleaks: no findings in M2.2 files (3 pre-existing findings in earlier files, unchanged); `pnpm audit --prod` unchanged (4, R-20).
- Migrations: a fully migrated database shows no difference from `schema.prisma`. On realistic pre-M2.2 rows, a failed deploy applied nothing and recovered with `migrate resolve`. Rollback restores the previous schema, re-applying gives identical pairings, and rollback is refused once a revision exists.
- 15 mutation checks, all caught by a failing test:
  - 6 in code: stale `expectedRevision` accepted; standalone BP accepted; `corrected` inferred from any revision; status change labelled as an edit; an editable table dropped from the policy; a paired component deletable alone.
  - 8 in the database (each applied alone and restored): IMPORT/AI refusal removed; allow-list widened; impersonation allowed; cleanup disabled; revisions forgeable or rewritable; evidence links editable; no-op edits creating revisions; re-pairing allowed (the live-database suites missed it; the migration test caught it).
  - The first database run let mutations accumulate and was discarded.
- Defects found and fixed during M2.2:
  - FK `SET NULL` updates would have failed without context, so they are now SYSTEM revisions.
  - Updates could turn a row into a standalone BP component.
  - Revisions could be forged by direct insert.
  - The conflict body's extra field was dropped by the error envelope, so it was removed.

Carried forward from M0.3 (still Implemented, not Tested):
- the GitHub Actions workflow has never run (no remote);
- the backend Docker image has never been built (registry access from Docker on this network);
- `dependency-audit` fails until R-20 is resolved.

None is reopened here.

Outstanding:
- no live check against the development database (not migrated);
- TD-38 (carried forward, partly mitigated), TD-41 to TD-46.

Clinical review (2026-12-05): the ADR-044 blood-pressure entry limits were referred to clinical review ([CR-001](../clinical-governance/CR-001-blood-pressure-entry-limits.md), TD-54). On 2026-12-05 the owner split ADR-044: the limits moved to ADR-051 (Proposed, held for CR-001), so M2.2 acceptance no longer waits for the review ([record](../engineering/OWNER-DECISION-M2.1-M2.2.md#8-owner-decision-split-adr-044-2026-12-05)). TD-54 stays open.

Acceptance review (2026-12-05, [record](../engineering/ACCEPTANCE-REVIEW-M2.1-M2.2.md)): an HDF-026 test gap was closed (clinician-share scope checks on the revision history), with a mutation check. Re-verified: unit 621/621, e2e 673/673. Ready for owner acceptance, subject to the decisions in the review §3.

Test-integrity re-verification (2026-12-05, TD-56): the database-error assertions in this milestone's suites now check the database's own message. Each guard was mutated alone and all were caught; no acceptance failure was found and the status is unchanged.

**M2.3 Standardisation & controlled vocabularies.**
- Scope: unit registry and conversions; symptom/condition vocabularies; medication fields; document categories. Preconditions: DD-022.
- Tests: conversion golden tests.

**M2.4 Duplicate detection & reconciliation.**
- Scope: candidate rules per type; reconciliation API.
- Tests: manual + import overlap.

**M2.5 Timeline completion.**
- Scope: condition/symptom/domain filters, correction visibility, healthcare-interaction branch, milestone branch.
- Tests: filter e2e; performance benchmark rerun.

**M2.6 OpenAPI contract & idempotency.**
- Scope: `@nestjs/swagger` generation; CI diff check; idempotency keys on create endpoints.
- Tests: contract diff; replay tests.

Status **In progress** (started 2026-12-05 on the owner's instruction). Plan: [M2.6-PLAN](../engineering/M2.6-PLAN.md). Owner decisions 2026-12-05:
- T1 `@nestjs/swagger`;
- T2 idempotency on the 17 health-record creates;
- T3 the idempotency design (ADR-054, Proposed);
- T4 TD-39 staged behind characterisation tests (ADR-055, Proposed);
- P1 a local diff check until CI runs on GitHub;
- P2 the P0 exception.

Implemented 2026-12-05 ([plan §8](../engineering/M2.6-PLAN.md#8-results-2026-12-05)):
- **OpenAPI (NFR-005, TD-08 closed):** `docs/api/openapi.json` (95 paths) and `openapi-staff.json` (30 paths) generated from the build; `npm run openapi:check` in the local verification and the CI workflow.
- **Contract with the intelligence service (NFR-005):** shared `contracts/intelligence/`; Python contract test (4) and backend contract spec (5); finding TD-67 recorded, not fixed.
- **Idempotency (OPS-002, ADR-054):** additive migration with rollback (femme_test only); optional `Idempotency-Key` on the 17 health-record creates; e2e `idempotency` (31).
- **TD-39 closed (ADR-055):**
  - the acceptance review found the first form short of T4;
  - the owner chose "Complete typed mappers";
  - the global interceptor is now replaced by typed per-row mappers inside each module's response mapper;
  - this is characterised by a full-suite inventory (80 routes) and proven by a permanent e2e guard and unit equivalence tests.
- **Review gaps closed:** a concurrent expired-key test (TD-68 behaviour); `ocrConfidence` contract tests (TD-67 stays open).
- **Mutation checks:** 21 mutants, all caught.
- **Evidence (2026-12-05 16:45–16:48Z, every step exit 0):**

  | Check | Result |
  |---|---|
  | Unit | 768/768 |
  | e2e | 820/820 (57 files) |
  | `tsc` | clean |
  | Build | OK |
  | OpenAPI check | up to date |
  | oxlint | 0 errors / 11 warnings |
  | Guarded schema diff | empty |
  | ruff / pytest | clean / 70/70 |
  | `trace.py --check` | passes |
  | gitleaks | clean |
  | Staff accounts left | 0 |
- **Status (owner decision "Yes, mark Tested", 2026-12-05): Tested.** NFR-005 and OPS-002 moved IP → TS.
- **Accepted 2026-12-05** (owner: "Accept M2.6, ADR-054 and ADR-055"; [record](../engineering/OWNER-DECISION-M2.6.md)): NFR-005 and OPS-002 are AC; ADR-054 and ADR-055 are Accepted. TD-66, TD-67 and TD-68 are carried open.

**M2.7 Data rights v1.**
- Scope: export job (CSV/JSON + originals); deletion workflow (DB, storage, jobs, derived); retention registry + purge jobs; account closure; data inventory and classification.
- **Plan approved and frozen 2026-12-08** (D1 to D24): [M2.7-PLAN](../engineering/M2.7-PLAN.md): stages A to F with two owner review gates. DD-050 and DD-055 to DD-057 decided; splits of DAT-020, DAT-022, HDF-035, NFR-006, IDN-038, IDN-042, SEC-060. Retention periods (D12) before Stage E.
- **Accepted 2026-12-08** as a backend milestone ([record](../engineering/OWNER-DECISION-M2.7.md)); nine requirements stay open, R-45 carried; synthetic data only.
- Tests: export completeness; deletion leaves zero rows/objects for the user.

**M2.9 Offline sync, server half (S3).**
- Added 2026-12-08 (owner-approved plan D1). Plan approved and frozen (D1 to D10, 30-day offline window): [S3-OFFLINE-SYNC-PLAN](../engineering/S3-OFFLINE-SYNC-PLAN.md), SHA-256 `03c51c1ae2d2ae7b468d4e7bd48a95da9a6d72d447788e38337626888456b5d0`. Server halves PLT-017 to PLT-019; the client store, queue and screens stay M15.3. **D5 amends retention R8:** offline operation markers are kept for the 30-day window; ordinary idempotency keys stay 24 hours. The P0 exception covers M2.9 with synthetic data only; R-08 stays open.
- Tests: replay of each supported type; conflicts; behaviour unchanged without the header.
- Stages A and B built; the Stage B gate approved 2026-12-08. [Stage C](../engineering/M2.9-STAGE-C.md). **Accepted 2026-12-08** ([record](../engineering/OWNER-DECISION-M2.9.md)); PLT-013 to PLT-015 stay open for M15.3.

### P3 — Clinical governance and safety

**Phase dependency (owner ruling 2026-12-06):** P3 follows its milestone dependency (M3.1 depends on M1.4, Tested), not the `P1 → P3` phase edge; see [PHASE-DEPENDENCIES](PHASE-DEPENDENCIES.md#owner-rulings-on-the-graph). P1's closure, including R-08, is unaffected. The P0 exception for P3 still needs approval.

**M3.1 Evidence sources & content model.** Plan [M3.1-PLAN](../engineering/M3.1-PLAN.md), approved and frozen 2026-12-06 (D1–D9 with safeguards; SHA-256 `b1b18a2e058c6472c856559031e48dfa9b0dcd988d2ff729e2bd9f66531c13d9`). Results: [M3.1-RESULTS](../engineering/M3.1-RESULTS.md).
- **Stage A done (2026-12-06):** schema, migration with rollback and database rules, record-registry classification; e2e `governance-registries-migration` (16); verification every step exit 0.
- **D4 keys fixed (2026-12-06):** the owner confirmed the approved list (12 domains, 6 specialties); recorded in the results, not in the frozen plan.
- **Stage B done (2026-12-06):** staff-only governance API, three permissions and D5 role mapping, audited writes, stable error codes; unit 799/799, e2e 889/889, every step exit 0.
- **Stage C done (2026-12-06):** 66 mutation checks (gaps closed by added tests; equivalents documented), ADR-057 (Proposed), the draft review checklist (D6), R-33, TD-70 to TD-72; unit 799/799, e2e 890/890, every step exit 0. **Awaiting owner acceptance review;** GOV-020 stays open (analytical outputs are typed with M7.1).
- **Acceptance audit prepared (2026-12-06):** [ACCEPTANCE-REVIEW-M3.1](../engineering/ACCEPTANCE-REVIEW-M3.1.md): three database-rule gaps (F1 to F3) found and **closed** by the owner-approved corrective stage (migration `20261206120000_governance_integrity`); F4 and F5 carried into M3.2 (R-34, R-35); unit 799/799, e2e 896/896, every step exit 0. **Awaiting the owner:** status moves and acceptance.
- **GOV-020 split (owner-approved 2026-12-06, ADR-032):** GOV-020 stays open as the parent, now assigned to M7.1. Its parts: GOV-027 (typed classes and the draft checklist; M3.1, TS), GOV-028 (checklist sign-off; M3.5, needs DD-047), GOV-029 (analytical outputs typed; M7.1). The standard exit gate's first item now holds for M3.1: GOV-021, GOV-022 and GOV-027 are TS.
- **Standard exit gate (2026-12-06):**
  1. **Requirements:** GOV-021, GOV-022 and GOV-027 meet their criteria; GOV-020 is the open parent (above).
  2. **CI:** the local equivalent of every CI step is green; GitHub Actions has never run (M0.3, exception P1).
  3. **FND-040:** the four tables hold no patient data and no health record; all are `NON_HEALTH` in the record registry (conformance test); staff accounts are disabled, never deleted, so the staff foreign keys are RESTRICT.
  4. **Security/privacy review note:** recorded in the task log (M3.1 review note, 2026-12-06).
  5. **Records:** traceability, risks (R-33 to R-35, TD-70 to TD-72), decisions (ADR-057) and this tracker are updated.
- **Accepted 2026-12-06** (owner: "Accept M3.1 and ADR-057"; [record](../engineering/OWNER-DECISION-M3.1.md)): GOV-021, GOV-022 and GOV-027 are AC; ADR-057 is Accepted. **GOV-020 stays PL** (open parent: GOV-028 needs DD-047 in M3.5, GOV-029 in M7.1). R-08, R-33 to R-35 and TD-70 to TD-72 are carried open; the decision did not accept them as deferred risks.
- **Safeguards:** GOV-020 stays open until its full coverage is shown; the P0 exception covers M3.1 with synthetic data only; R-08 stays open.
- **Status history (2026-12-06): Tested, then Accepted (below).** GOV-021 and GOV-022 moved to TS. **GOV-020 stays PL** (analytical outputs are typed with M7.1; the review checklist is a draft awaiting DD-047). Evidence: full verification 2026-12-06 05:26–05:30Z, every step exit 0: unit 799/799, e2e 896/896, tsc, build, OpenAPI check, lint at the 11-warning baseline, schema diff none, ruff, pytest 70, trace 966 requirements 0 problems, gitleaks clean; fingerprint `032e239f…e876`; the audit's probes refused on the corrected schema; 90 mutants caught (66 + 24, gaps closed). **Not Accepted:** only the owner records acceptance.

**M7.2 Reproductive analysis service and prediction jobs.** Plan [M7.2-PLAN](../engineering/M7.2-PLAN.md), **approved and frozen 2026-12-06** (D1–D18 as recommended; SHA-256 `a35842b72504ecfc9a813e67d671e134a3f052cb78f1649f5c9bfd2f1db74bdf`). Python engine (robust features, model suite, personal backtest, fusion, conformal calibration, abstention) behind a validated service client; first real analysis in the M7.1 registry; predictions as a projection of findings; ovulation and fertile-window mechanism built but inactive until a reviewed rule is approved. ADR-032 split applied: REP-031 and REP-032 (parents) with REP-040 (M7.2) and REP-041 (M3.5, needs DD-047). DD-016 stays OPEN (interim of D8 only); P0 exception synthetic data only; R-08 open. Stage A built and verified ([M7.2-STAGE-A](../engineering/M7.2-STAGE-A.md)); the owner accepted it at the review gate; Stage B (route, contract, fuzz and performance, [M7.2-STAGE-B](../engineering/M7.2-STAGE-B.md)) and Stage C (backend wiring, the first real analysis end to end, [M7.2-STAGE-C](../engineering/M7.2-STAGE-C.md)) and Stage D (fertility mechanism, built and inactive until a reviewed rule exists, [M7.2-STAGE-D](../engineering/M7.2-STAGE-D.md)) are built; Stage E (mutation, probe, measurements, ADR-062 Proposed, exit review, [M7.2-STAGE-E](../engineering/M7.2-STAGE-E.md)) is complete. The pre-acceptance hardening follow-up (TD-77/78/79, token rotation) is recorded in section 7 of that file.
- **Accepted 2026-12-06** (owner: "Accept M7.2"; [record](../engineering/OWNER-DECISION-M7.2.md)): REP-030, REP-039, INT-005 and REP-040 are AC; ADR-062 is Accepted; TD-03 is closed; TD-77, TD-78 and TD-79 are resolved. **REP-031 and REP-032 stay PL** (parents, met only when REP-041 in M3.5 is TS, which needs DD-047). REP-037, REP-038 and INT-002 are unchanged (their UI, copy-review and assistant-test parts belong to later milestones). DD-016 and DD-055 stay OPEN; R-08, R-38 and TD-80 stay open; the decision does not accept them as deferred risks.
- **Evidence at acceptance:** full verification 2026-12-06 (unit 924/924, e2e 1082/1082, pytest 1015/1015, tsc, build, OpenAPI up to date, lint at the 11-warning baseline, schema diff none, ruff, trace 977 requirements 0 problems, gitleaks clean); fingerprint `ab0ca09b1c49009395a5539976bae0835719db69d729e0a0b5f6ea5faf97aa8c`.

**M7.1 Findings and evidence store.** Plan [M7.1-PLAN](../engineering/M7.1-PLAN.md), **approved and frozen 2026-12-06** (D1–D14 as recommended; SHA-256 `4274b9fb57cf1ed5dbdd25177de0ed79e8e29af46ef9af87eb347537ef3ba756`). Derived IDs OPS-026 (M7.1) and OPS-027 (M6.5) under OPS-025. Empty analysis registry; no clinical content; P0 exception synthetic data only; DD-055 open (interim rule only). Stages A to D complete (see [M7.1-STAGE-A](../engineering/M7.1-STAGE-A.md), [B](../engineering/M7.1-STAGE-B.md), [C](../engineering/M7.1-STAGE-C.md), [D](../engineering/M7.1-STAGE-D.md)); 236 mutants (226 caught, 10 equivalent), independent probe with three findings fixed on approval. ADR-061 Proposed. Status: Tested (owner-approved 2026-12-06), then **Accepted 2026-12-07** (owner: "mark m7.1 in w2 as accepted, as it is done and tested"; [record](../engineering/OWNER-DECISION-M7.1.md)). ADR-061 Accepted; TD-22 closed. **No requirement status moved;** DD-055, the M2.7 export and deletion hand-offs and OPS-027 (M6.5) stay open.

**M3.3 Rule & relationship registry.** Plan [M3.3-PLAN](../engineering/M3.3-PLAN.md), **approved and frozen 2026-12-06** (D1–D12 as proposed; SHA-256 `ed5db1a1200d1bb40dcf44a4bd464871557ac62972936c308d4d87d74d802415`). The registry ships empty: no rule is seeded. The rule lifecycle is built here with the M3.1 audit's lessons (forward-only status, frozen identity, an explicit reviewer-role check) in the first migration. ADR-032 splits applied: GOV-031 (parent, now M3.2) with GOV-034 (M3.3) and GOV-035 (M3.2); CXI-041 (parent, now M7.1) with CXI-045 (M3.3) and CXI-046 (M7.1). The P0 exception applies to M3.3 with synthetic data only; R-08 stays open. Status: **Tested** (owner-approved 2026-12-06), **not Accepted**.
- **Stages A to C done (2026-12-06):** [M3.3-RESULTS](../engineering/M3.3-RESULTS.md). Migration `20261206130000_rule_registry` with all review rules, the registry and admin services, the staff API with the reviewer-role check in the service (R-34), ADR-058 (Proposed), TD-73 and TD-74. Unit 811/811, e2e 940/940, every step exit 0; 95 mutants (91 caught after closing two gaps, 4 equivalent); the M3.1 auditor's probes re-run against it. **Acceptance audit done 2026-12-06:** [ACCEPTANCE-REVIEW-M3.3](../engineering/ACCEPTANCE-REVIEW-M3.3.md): not recommended for acceptance yet; one genuine defect in the registry's read by version (F1, latent until M7.1) and a platform-wide NUL-byte finding (F2, TD-75); full verification re-run, 10 of 10 sampled mutants re-caught. **Corrective stage for F1 and F3 done (owner-approved):** the registry and usage services refuse malformed references; unit 820/820, e2e 942/942, every step exit 0; F2 (TD-75) and F4 await the owner. **Status moved 2026-12-06 (owner: "Yes, move statuses"):** GOV-030, GOV-034, CXI-040 and CXI-045 PL to TS (evidence on each requirement row); M3.3 Planned to **Tested**. The parents GOV-031 (M3.2) and CXI-041 (M7.1) stay PL. **Not Accepted:** only the owner records acceptance. F2 (NUL bytes, TD-75) and F4 (a review-date limit) remain undecided. Nothing committed.

**M3.1 Evidence sources & content model.** Registries and review metadata. **M3.2 Content review workflow & CMS:** admin console flows and lifecycle reminders. **Carried in from the M3.1 acceptance audit (owner-approved 2026-12-06):** the review action enforces the clinical reviewer role (R-34); evidence-source history and a snapshot at approval, with a flag on content whose cited source is retired or reassessed (R-35); review comments that do not alter text; separate review and publish permissions; paging on the governance lists (TD-70). **M3.3 Rule & relationship registry:** versioned rules and relationships; services read by id@version; version-usage index. **M3.4 Safety rules & emergency guidance:** rule engine, reviewed guidance, crisis resources (region per DD-045), language-safety lint. **M3.5 Governance packs:** template plus signed packs per condition/life stage before each module (DD-047 reviewer sourcing).
- Tests: publish blocked without review; rule versioning; safety-rule fixtures.
- **M3.2 plan approved and frozen 2026-12-08** (D1 to D16): [M3.2-PLAN](../engineering/M3.2-PLAN.md), SHA-256 `db4f8e5d674c636328958b8ef692ceafa3eb514a7d96e00f9fa57721cdaf011a`. Stages A to E, one review gate before anything is served to a patient. GOV-023 split into GOV-036 (M3.2) and GOV-037 (M4.3). Governance owner (D13): the project owner until a clinical lead exists; quarterly. The P0 exception covers M3.2 with synthetic data only; R-08 stays open. Publishing stays off by default until DD-047. Status unchanged (Planned).
- **Stage B review gate passed 2026-12-08** (G1 to G4 approved; G1 and G3 provisional, R-46): [M3.2-STAGE-B](../engineering/M3.2-STAGE-B.md). Stage C builds the patient read API without enabling patient access. [Stage C](../engineering/M3.2-STAGE-C.md) approved 2026-12-08. [Stage D](../engineering/M3.2-STAGE-D.md) built. **Accepted 2026-12-08** as a backend milestone ([record](../engineering/OWNER-DECISION-M3.2.md)); GOV-042 stays open; publishing and serving stay off.

### P4 — Web application v1

**M4.1 Web foundation** (Next.js, Tailwind, design system, generated client, auth UX, i18n scaffolding, axe CI). **M4.2** onboarding/profile/consent UI. **M4.3** record UIs. **M4.4** timeline UI. **M4.5** dashboard v1 and quick logging. **M4.6** data-rights and security-centre UI.
- Tests: Playwright e2e per journey J1–J4, J9; accessibility checks.
- **Gate G1** (internal alpha, synthetic data only) after M4.6.
- **Backend, intelligence and AI first: plan APPROVED 2026-12-06** ([BACKEND-INTELLIGENCE-AI-PLAN](BACKEND-INTELLIGENCE-AI-PLAN.md); audit in [COVERAGE-AUDIT-2026-12-06](COVERAGE-AUDIT-2026-12-06.md)). Frontend deferred; the "no frontend" constraint stays; the user-app-first plan is superseded. Eleven waves schedule all 83 remaining backend milestones (790 requirements) in dependency order; splits S1 to S7 are applied milestone by milestone. **Next: W0 (the M3.3 acceptance audit and the M1.6 closure), then the M7.1 plan; DD-047 is the first decision to take.** No status changed.

### P5 — Secure documents and laboratory intelligence

**M5.1** object storage + encryption + KMS (ADR-013), AV scan (DD-048). **M5.2** document types, tags, classifier suggestion. **M5.3** table/date extraction, calibrated confidence, evaluation dataset and thresholds (DD-024). **M5.4** review UI with page evidence, document history. **M5.5** lab-results API, standard codes, comparisons, TSH/T3/T4 trends, accessible charts.
- **M5.1 plan approved and frozen 2026-12-08** (D1 to D12): [M5.1-PLAN](../engineering/M5.1-PLAN.md), SHA-256 `9e6da3c2eb7cdc5c538a9eb4dd1cdc8c43ebbb00c7b6f8d03aa737fc69bea25f`. Envelope encryption on local disk, ClamAV scanning; object storage waits for DD-053; DD-049 stays open. Split: DOC-004 (DOC-065, DOC-066). One review gate, after Stage D. Synthetic data only.
- [Stage A](../engineering/M5.1-STAGE-A.md) built 2026-12-08: encrypted file format and key provider.
- [Stage B](../engineering/M5.1-STAGE-B.md) built 2026-12-08: documents and exports stored encrypted; convert and rotate commands. New debt TD-108.
- [Stage C](../engineering/M5.1-STAGE-C.md) built 2026-12-08: uploads scanned by ClamAV. 
- [Stage D](../engineering/M5.1-STAGE-D.md) 2026-12-08: audit, [key management](../engineering/KEY-MANAGEMENT.md), lifecycle tests. **Accepted 2026-12-08** ([record](../engineering/OWNER-DECISION-M5.1.md)); plan amended (A1 to A4).
- **Moved to M6.5, still open:** DOC-004, SEC-021, DOC-066 (object storage, DD-053), DAT-022, DAT-042 (deletion on the production target), SEC-020 (encryption in transit and elsewhere at rest), SEC-022 (key access audit).
- **M5.2 plan approved and frozen 2026-12-08** (D1 to D13, clarifications C1 to C4): [M5.2-PLAN](../engineering/M5.2-PLAN.md), SHA-256 `a62724f9ac0c481f20e22bb037b0ad5c0c48d7e21aba231f085c896c0388f383`. Certificate type, type change, tags, duplicate notice, suggested type; DD-023 and DD-025 decided. One review gate, after Stage D. Synthetic data only. Amended the same day (A1 to A4), SHA-256 after amendment `24a80f2494cb7ef0b6b91b19dd0b99a426535f64bef0abc79f8b7c776dfe8469`; **Stage A approved**.
- [Stage A](../engineering/M5.2-STAGE-A.md) built 2026-12-08: certificate type, type changes, identical uploads.
- [Stage B](../engineering/M5.2-STAGE-B.md) built 2026-12-08: tags and filtering, hers alone.
- [Stage C](../engineering/M5.2-STAGE-C.md) built 2026-12-08: suggested document type, applied only on her acceptance.
- [Stage D](../engineering/M5.2-STAGE-D.md) 2026-12-08: audit; two Stage B faults fixed. **Accepted 2026-12-08** ([record](../engineering/OWNER-DECISION-M5.2.md)); R-50, TD-112, DD-024, DD-049 carried.
- **M5.5 Accepted 2026-12-11** (owner: "Accept M5.5"; [record](../engineering/OWNER-DECISION-M5.5.md)), built headless; DOC-054 split into DOC-073 (accepted) and DOC-074 (M5.4); the counts kept under R18 and seen with the intelligence-monitoring permission, as proposed.
- [Stage D](../engineering/M5.5-STAGE-D.md) 2026-12-11: audit; **acceptance requested**, with the DOC-054 split and two decisions (retention of the counts, who sees them).
- [Stage C](../engineering/M5.5-STAGE-C.md) built 2026-12-11: append-only document history (existing documents reconstructed), evidence additions, anonymous correction counts for staff, profile summary. Stage D awaits the owner.
- [Stage B](../engineering/M5.5-STAGE-B.md) built 2026-12-11: history with filters and pages, one test over time with each result's own range, panels, condition links; glucose never converted (D6). Stage C awaits the owner.
- [Stage A](../engineering/M5.5-STAGE-A.md) built 2026-12-11: laboratory vocabulary (53 tests, LOINC), exact mapping, her choice, existing results read once; one wrong LOINC code caught by check digit and corrected; TD-115. Stage B awaits the owner.
- **M5.5 plan approved and frozen 2026-12-11** (D1 to D16): [M5.5-PLAN](../engineering/M5.5-PLAN.md), SHA-256 `ed46492b6437a81f18bd6a5f4337b1b3703fdfcbe8d98080d5b4dd3b1335f856`. Built headless with S5 (document history, evidence and correction-rate APIs); LOINC for laboratories (DD-022b decided for labs). Synthetic data only. Nothing built.
- **M13.1 plan approved and frozen 2026-12-18** (D1 to D12 as recommended): [M13.1-PLAN](../engineering/M13.1-PLAN.md), SHA-256 `d5b3dfc5217c4a2aa2d9cf5b1be52e4a7a8eab2a99f0433e0c61940c029aea9a`. DD-030 and DD-031 answered for the build (hosted API behind an adapter; retention her choice, default 30 days) with data residency and the vendor agreement left to legal. Synthetic data only. Nothing built.
- **M13.2 amendment 1 approved 2026-12-18** (owner: "Yes, amend M13.2"): [M13.2-AMENDMENT-1](../engineering/M13.2-AMENDMENT-1.md), SHA-256 `609bfd956f840c39d18a5871e52e918fe7fccab4e6ad45b273d46d6546569943`. Adds D18 (series facts) and D19 (cycle position), AC11 and AC12 and a stage B2; D1 to D17 unchanged. **M13.9 added** as a follow-up (PMDD days, fertility attempts, bleeding days and life stage readable by FEMME AI); no plan yet. Nothing built.
- **M13.2 plan approved and frozen 2026-12-18** (D1 to D17 as recommended): [M13.2-PLAN](../engineering/M13.2-PLAN.md), SHA-256 `83f95ccf4b850cf0243882753e0fa440a652cdc2f60cf49ac7fa8604a4126df3`. Includes amendment A1 to the accepted M13.1 (two new AI categories, an `available` flag; the journal and lifestyle stay withheld from AI). No model is called in this milestone. Synthetic data only. Nothing built.
- **M13.8 added 2026-12-18** (owner: "as per plan add m13.8"): **Voice companion**, after the assistant (M13.4) and the voice backend (S1): FEMME AI speaks in a calm default voice or in a loved one's voice made only from that person's own consent (invitation link or in-person session, adult confirmation, random-sentence check). Labelled synthetic; urgent guidance never in a cloned voice; revocable; deleted with her account. **A voice of someone who has died is out of scope** (owner, 2026-12-18). AI-098 to AI-103. No plan and nothing built.
- **M5.7 added 2026-12-13** (owner: "Yes, add M5.7"): condition mentions in documents, for all condition modules, built after them; DOC-075 to DOC-078. Never from symptoms or values. No plan and nothing built.
- **M5.6 added 2026-12-09** (owner: "Yes, add M5.6", after asking how extraction can work on real and unreadable reports). **Real-world extraction hardening**, after M5.4 and M6.4 (wave W4): (1) measure the current reader on consented, de-identified real reports and write the real failure modes into a new baseline; (2) harder synthetic layouts first: photos, skew, shadows, stamps, two-column and merged cells, other label wordings, Hindi and regional-language headers; (3) unreadable pages: clean-up, deskew, a retake prompt and a "not readable" result in place of a poor reading; (4) a reviewed AI-assisted reader for unstructured pages that only proposes rows beside the original image, never confirms (needs the provider decision DD-030 and a privacy review); (5) confidence calibrated on real documents; (6) handwriting detected and always LOW; (7) real-document release thresholds set with the owner and, where it matters, a clinician. **Takes over DOC-068, DOC-070 and DOC-072 from M5.3** (moved with the owner's approval). Not planned yet: a plan with numbered decisions comes first. Until it is accepted, extraction is a first draft she must check.
- **M5.3 Accepted 2026-12-09** (owner: "Accept M5.3"; [record](../engineering/OWNER-DECISION-M5.3.md)), on documents we generated, with R-54 open; DOC-068, DOC-070 and DOC-072 moved to M5.6.
- **M5.3 plan approved and frozen 2026-12-09** (D1 to D13): [M5.3-PLAN](../engineering/M5.3-PLAN.md), SHA-256 `c11d48f0fc1d47164974001594251b3ec9b852d219e547ed20a97fc442adb87b`. Evaluation set first; table, unit and date extraction; thresholds as a gate. Splits: DOC-028 (DOC-067, DOC-068), DOC-060 (DOC-069, DOC-070), DOC-061 (DOC-071, DOC-072). Synthetic data only.
- [Stage A](../engineering/M5.3-STAGE-A.md) built 2026-12-09: evaluation set, scoring, baseline; **R-52 found**; approved by the owner, baseline frozen as evidence.
- [Stage B](../engineering/M5.3-STAGE-B.md) built 2026-12-09: rows and columns from word positions, units as printed; every D3 threshold except dates met on the synthetic set.
- [Stage C](../engineering/M5.3-STAGE-C.md) built 2026-12-09: collection and report dates (ambiguous never guessed; accepted by her, setting only the document date), HIGH/LOW confidence with reasons; the release gate passes on the synthetic set. Stage D (gate in CI, adversarial audit, acceptance) awaits the owner.

### P6 — Real-data readiness (Gate G2)

**M6.1** threat model + external security assessment; fix criticals and highs. **M6.2** backups, PITR, restore drill, RPO/RTO (DD-051). **M6.3** incident response runbooks + tabletop. **M6.4** DPDP legal review, privacy notice, vendor assessments, retention exceptions. **M6.5** production observability, alerting, staged deployment, migration policy.
- [Stage A](../engineering/M11.1-STAGE-A.md) built 2026-12-12: dataset contract and checks, domain registry (18 readable, 8 withheld), trust filter, extraction under one audited access decision; 35 unit and 10 end-to-end tests, 25 of 25 mutations caught.
- [Stage B](../engineering/M11.1-STAGE-B.md) built 2026-12-12: exact unit normalisation, codes only from exact or chosen readings (LOINC for laboratory tests), per-domain records with controlled qualifiers; 93 new unit and 1 new end-to-end test, 29 of 29 mutations caught.
- [Stage C](../engineering/M11.1-STAGE-C.md) built 2026-12-12: alignment, spans, window, limit, fingerprint and `build`; 35 of 35 mutations caught; end to end 2200/2201 with one clock-dependent accepted test (TD-120).
- [Stage D](../engineering/M11.1-STAGE-D.md) done 2026-12-12: golden scenarios, cost (20,025 records in about 0.65 s), audit fixes, 72 of 72 mutations caught. Acceptance requested.
- **M11.2** plan approved and frozen 2026-12-12 (D1 to D9); [Stage A](../engineering/M11.2-STAGE-A.md) built: relationship contract and eligibility; 30 of 30 mutations caught; full verification green.
- [M11.2 Stage B](../engineering/M11.2-STAGE-B.md) built: cycle position and phase, event windows, series, engine service; 39 of 39 mutations caught; e2e 2218/2218 on the second run (TD-122).
- [M11.2 Stage C](../engineering/M11.2-STAGE-C.md): golden scenario, properties, cost (16,125 records in 0.42 s), two defects fixed; all green. Acceptance requested.
- **M11.3** plan approved and frozen 2026-12-12 (D1 to D10); [Stage A](../engineering/M11.3-STAGE-A.md) built: frequency, exposure, trend and comparison methods; 37 of 37 mutations caught; all green. D11 (count each episode once) approved.
- [M11.3 Stage B](../engineering/M11.3-STAGE-B.md) built: correlation, baseline, anomaly flags, correction; 70 of 70 mutations caught; all green. D12 revised and approved: anything over time is descriptive only ([validation](../engineering/M11.3-D12-VALIDATION.md)). 
- [M11.3 Stage C](../engineering/M11.3-STAGE-C.md) built: declared analyses, the service route, D11 and D12 enforced, degradation; all green on the second full run.
- [M11.3 Stage D](../engineering/M11.3-STAGE-D.md): timing test evaluated, cost 0.55 s, three audit findings fixed, all green. **Acceptance requested:** CXI-023, 024, 026, 028, 029, INT-003 and ADR-084; CXI-025 and 027 partly met.
- **M11.3 Accepted 2026-12-12** (owner: "Accept M11.3"; [record](../engineering/OWNER-DECISION-M11.3.md)): CXI-023, 024, 026, 028, 029, INT-003 and ADR-084; CXI-025 and CXI-027 stay open.
- **M11.2 Accepted 2026-12-12** (owner: "Accept M11.2"; [record](../engineering/OWNER-DECISION-M11.2.md)): CXI-022 and ADR-083.
- **M11.1 Accepted 2026-12-12** (owner: "accept m11.1", keeping the newest records at the limit; [record](../engineering/OWNER-DECISION-M11.1.md)): CXI-020, CXI-021, TML-019 and ADR-082.
- **M11.1 plan approved and frozen 2026-12-12** (D1 to D15): [M11.1-PLAN](../engineering/M11.1-PLAN.md), SHA-256 `8e0b80291ecf55c8a8ef88d1ab9527b48dc3a306797684727f53717ead710340`. Internal dataset service; v1 omits lifestyle and wellbeing records (M10.1 D5 stands); ADR-082 Proposed. Stage A starting.
- **M6.1 Accepted 2026-12-12** (owner: "Accept M6.1"; [record](../engineering/OWNER-DECISION-M6.1.md)): SEC-030, SEC-073, GOV-061 and ADR-081; **R-55 stays open** (76 High, 1 Critical scanner findings; the P6 criterion "no open critical/high" is not met as worded); SEC-074 and GOV-062 open; F-15, F-16 and the other Stage D decisions not yet decided.
- [Stage D](../engineering/M6.1-STAGE-D.md) 2026-12-11: threat-model CI check, rotation and access-review runbooks (rehearsed), penetration-test scope; R-09 closed by the owner; F-15, F-16 found; **acceptance requested**.
- [Stage C](../engineering/M6.1-STAGE-C.md) 2026-12-11: both Medium and 6 of 8 Low fixed with tests; R-55 added; unit 1593, e2e 2184. Stage D next.
- [Stage B](../engineering/M6.1-STAGE-B.md) 2026-12-11: assessment; [findings](../security/FINDINGS.md): in FEMME's own code 0 Critical, 0 High, 2 Medium, 8 Low, 4 Info (third-party scanner findings are separate, risk R-55); **review gate**, nothing fixed.
- [Stage A](../engineering/M6.1-STAGE-A.md) 2026-12-11: [threat model](../security/THREAT-MODEL.md) v1, 53 threats, 99 test references checked, 11 gaps for Stage B. Documentation only.
- **M6.1 plan approved and frozen 2026-12-11** (D1 to D12): [M6.1-PLAN](../engineering/M6.1-PLAN.md), SHA-256 `25e6ceb5b386b76f06715f57883147bb7a1c635b64d981af25fa56f19172b390`. Threat model mapped to tests, internal assessment (Semgrep, ZAP, Trivy, route review) against the local stack only, review gate after Stage B; SEC-017 split (SEC-073 now, SEC-074 independent test before real data, M6.4) and GOV-013 split (GOV-061 now, GOV-062 with M6.3). Nothing built.
- **Gate G2** (private beta with real health data) requires P1, M2.7, M3.4, M5.1 and P6 complete with evidence. (The storage requirements moved from M5.1 on 2026-12-08 sit in M6.5, part of P6, so the gate still needs them.)

### P7 — Deterministic intelligence and reproductive health

**M7.1** findings store, outbox events, staleness/recalculation, intelligence monitors. **M7.2** FastAPI reproductive endpoint wiring the existing library (fill `engine.py`), prediction job, consent gating, supersession, governance approval of methods. **M7.3** cycle metrics, phases, calendar and trends UI. **M7.4** cycle-day mood/energy/pain/symptom logging. **M7.5** fertility/TTC journey.

### P8 — Notifications, reminders and follow-ups

**M8.1** planner, channels, preferences, quiet hours, caps, dedupe, history, privacy-safe templates. **M8.2** medication reminders. **M8.3** check-ins and inactivity handling. **M8.4** safety-escalation path independent of engagement settings.
- **M8.1 plan approved and frozen 2026-12-08** (D1 to D12): [M8.1-PLAN](../engineering/M8.1-PLAN.md), SHA-256 `9d815d962285c5765154c679f72cdeb014f8b6fc5cb1d1d86ec44b6815062497`. In-app and email only (push with M15.1); defaults: quiet hours 21:00 to 08:00, 5 non-security notifications a day, new device = signature unseen for 90 days; notification history kept 12 months (placeholder, not legally reviewed; takes effect when built). Splits: NOT-001 (NOT-015, NOT-016), NOT-013 (NOT-017, NOT-018). One review gate before anything triggers a message. The P0 exception covers M8.1 with synthetic data only; R-08 stays open. Status unchanged (Planned).
- Stages A to C built (gate approved 2026-12-08; email off by default). [Stage D](../engineering/M8.1-STAGE-D.md). **Accepted 2026-12-08** ([record](../engineering/OWNER-DECISION-M8.1.md)); NOT-001 (M15.1) and NOT-013 (M8.2) stay open; R-47 carried.
- [Stage A](../engineering/M8.3-STAGE-A.md) built 2026-12-09: check-in schedules, her choices, occurrence calculation and planning; nothing is sent. Stage B awaits the owner's review gate.
- [Stage B](../engineering/M8.3-STAGE-B.md) built 2026-12-09: sending under the notification rules (quiet hours, limit, pause, snooze; held back, expired after 24 or 72 hours); generic wording. Stage C awaits the owner.
- [Stage C](../engineering/M8.3-STAGE-C.md) built 2026-12-09: answer, skip, put off (twice), stop; a wellbeing answer makes exactly one record; a put-off check-in comes back. Stage D awaits the owner.
- **M8.3 Accepted 2026-12-11** (owner: "Accept, not D15"; [record](../engineering/OWNER-DECISION-M8.3.md)). D15 declined: the M7.4 and M10.1 reader limits stand.
- [Stage D](../engineering/M8.3-STAGE-D.md) built 2026-12-11: opt-in document follow-up, the gentle inactivity message (not yet counting logs that earlier decisions protect), pause all, the proactive-prompt gate, audit. **Acceptance requested**; new decision D15 put to the owner.
- **M8.3 plan approved and frozen 2026-12-09** (D1 to D14): [M8.3-PLAN](../engineering/M8.3-PLAN.md), SHA-256 `729bab645476c492da7b8a5909faaf9aa37a48d10bff8c4fb97be7401676fae7`. Her own check-in schedules and tracking reminders, ordinary notification rules, a gentle inactivity message, an opt-in lab follow-up, the proactive-prompt gate; review gate before Stage B. Synthetic data only. Nothing built.
- **M8.2 plan approved and frozen 2026-12-08** (D1 to D13): [M8.2-PLAN](../engineering/M8.2-PLAN.md), SHA-256 `e6c6439cf90ad31ba7a2023c93cce1f8e52eca9fd93a298583e95573abd6cedc`. Reminders from schedules, no write path to them; review gate before Stage B. Synthetic data only.
- [Stage A](../engineering/M8.2-STAGE-A.md) built 2026-12-08: choices, times, planning and cancelling; nothing sent. Gate approved.
- [Stage B](../engineering/M8.2-STAGE-B.md) built 2026-12-09: sending, quiet hours, snooze, pause, preferences.
- [Stage C](../engineering/M8.2-STAGE-C.md) built 2026-12-09: answers, optional missed records, history.
- [Stage D](../engineering/M8.2-STAGE-D.md) 2026-12-09: audit; four defects fixed. **Accepted 2026-12-09** ([record](../engineering/OWNER-DECISION-M8.2.md)); R-51, TD-113, TD-114 carried.

### P9 — Clinical connection

**M9.1** sharing API + access log. **M9.2** access codes (DD-006, DD-008). **M9.3** PDF report service and templates. **M9.4** directory and credential verification operations. **M9.5** nearby discovery with coarse/one-time location.

### P10 — Lifestyle records and condition modules

**M10.1** wellness records (also unblocks M7.4). **M10.2** condition framework (typed entities, dashboards, report templates, timeline branches). **M10.3–M10.9:** migraine → PCOS → thyroid → endometriosis → adenomyosis → PMDD → menopause. Each requires its signed governance pack and red-flag rules.

### P11 — Cross-Condition Intelligence Engine

**M11.1** data layer + normalisation. **M11.2** relationship/feature engine. **M11.3** methods library. **M11.4** insight UI, interactive analytics, findings in reports. **M11.5** approved relationship set v1 (CXI-051..061; CXI-062 blocked on DD-027).

### P12 — Life stages

**M12.1** life-stage engine + pregnancy-ended path. **M12.2** pregnancy journey. **M12.3** maternal tracking and tools. **M12.4** pregnancy education and safety. **M12.5** postpartum and feeding. **M12.6** dependents/guardians and baby records.

### P13 — FEMME AI

**M13.1** provider adapter (DD-030), AI consents, memory and retention, monitoring, degradation. **M13.2** orchestrator, retrieval adapters, decision priority. **M13.3** safety layer and evaluation harness as a CI gate. **M13.4** assistant v1. **M13.5** conversational logging. **M13.6** tool execution with confirmation tokens. **M13.7** multilingual assistance.

### P14 — PAHE and proactive intelligence

**M14.1** preference store. **M14.2** adaptive experience with stability (DD-032). **M14.3** evaluation. **M14.4** proactive observations (DD-033 caps). **M14.5** AI–PAHE integration.

### P15 — Mobile, offline and multimodal

**M15.1** Expo foundation, including the ADR-012 decision (mobile refresh transport, moved from M1.1 on 2026-12-05) (DD-034). **M15.2** parity. **M15.3** offline sync (DD-043). **M15.4** voice (STT/TTS, transcript review, voice eval). **M15.5** image observations (consent, eval DD-029).

### P16 — Integrations

**M16.1** framework. **M16.2** HealthKit/Health Connect (DD-039). **M16.3** wearables (DD-040). **M16.4** labs/providers/FHIR. **M16.5** ABDM (**Blocked**: DD-041).

### P17 — Behaviour and wellness intelligence

**M17.1** signal collection (DD-035, DD-036). **M17.2** baseline/change engine. **M17.3** wellness experiences (DD-037).

### P18 — Community

**M18.1** social profiles/graph. **M18.2** communities and moderation (DD-046). **M18.3** messaging. **M18.4** partner and trusted-person sharing.

### P19 — Validated machine learning

**M19.1** ML governance, model registry, data-readiness criteria. **M19.2** candidate models, each with a model card, evaluation and governance sign-off.

### P20 — Scale, continuous assurance and expansion

**M20.1** load and performance. **M20.2** recurring DR drills and security reassessments. **M20.3** privacy-conscious analytics. **M20.4** regional languages. **M20.5** production validation programme → **Gate G3** (public launch, scope per DD-054).

**M7.3 Cycle analytics and calendar (headless backend half).** Plan [M7.3-PLAN](../engineering/M7.3-PLAN.md), **approved and frozen 2026-12-06** (D1–D16 as recommended; SHA-256 `e97eeb17541e5c0d2eabb571f205b36e81b43d6fd8384a9197cbe902f2d663ab`). Tier A descriptive analytics (history, variability, trends) from one Python implementation computed on request; Tier B pattern findings under a new `CYCLE_INSIGHTS` consent purpose; a typed calendar with recorded and estimated entries kept apart; phases beyond recorded days only with a current ovulation estimate; variability flag only from a reviewed rule. ADR-032 split applied: REP-004, REP-006 and REP-033 stay as parents with REP-043, REP-042 and REP-045 (M7.3) and REP-044 (M3.5, needs DD-047). DD-016 stays OPEN (pregnancy interim of D11 only); P0 exception synthetic data only; R-08 open. Status unchanged (Planned). **Order within W2 (owner, 2026-12-06, "Keep M7.3, start Stage A"): M7.3 runs ahead of M10.1** (no dependency broken; recorded as plan section 13). **Stage A built and verified** ([M7.3-STAGE-A](../engineering/M7.3-STAGE-A.md)): exact trend test, history, variability, trends and patterns in the Python library, 40 new tests, seeded evaluation with frozen gates; passed the owner review gate 2026-12-06 ("Alpha 0.05, start B"): **trend alpha is 0.05**, pattern parameters frozen as measured, the legacy 7-day constant stays untouched until M3.5. **Stage B built and verified** ([M7.3-STAGE-B](../engineering/M7.3-STAGE-B.md)): two service routes, 21 shared scenario fixtures, fuzzing and budgets; Python 1118; backend unchanged. **Stage C built and verified** ([M7.3-STAGE-C](../engineering/M7.3-STAGE-C.md)): five owner-only endpoints, the `cycle-patterns` analysis and `CYCLE_INSIGHTS` purpose, consent-gated triggers; backend unit 986, e2e 1112; two defects found and fixed in replay. **Stage D built and verified** ([M7.3-STAGE-D](../engineering/M7.3-STAGE-D.md)): the calendar endpoint with recorded and estimated entries as different types, stale estimates listed without dates, the phase mapping (only with current estimates, never from a fixed cycle day), pregnancy suppression, her time zone; unit 1007, e2e 1120. One finding in accepted M7.2 code (TD-81) awaits your decision. **TD-81 fixed on the owner's approval; Stage E built and verified** ([M7.3-STAGE-E](../engineering/M7.3-STAGE-E.md)): independent probes (one real defect fixed: calendar year 0000 returned 500), mutation checks (Python analytics 110 of 116, backend at least 203 of 230, every survivor classified), measurements (history 64 ms, calendar 19 ms at the limits), ADR-063 (Proposed), R-39 and TD-82. Unit 1036, e2e 1128, pytest 1124. 
- **Accepted 2026-12-06** (owner: "Accept M7.3"; [record](../engineering/OWNER-DECISION-M7.3.md)): REP-003, REP-007, REP-008, REP-034, REP-035, REP-036, REP-042, REP-043 and REP-045 are AC; ADR-063 is Accepted; TD-81 is closed. **REP-004, REP-006 and REP-033 stay PL** (parents) and REP-044 stays PL (M3.5, needs DD-047). DD-016 and DD-055 stay OPEN; R-08, R-38, R-39, TD-80 and TD-82 stay open; the decision does not accept them as deferred risks. Evidence: full verification 2026-12-06 (unit 1036/1036, e2e 1128/1128, pytest 1124/1124, tsc, build, OpenAPI up to date, lint at the 11-warning baseline, schema diff none, ruff, trace 981 requirements 0 problems, gitleaks clean); fingerprint `4ca513b1be40eed4906f0c4667effc6cc5e8a73bec5976bca109a8969222421c`.

**DD-022 (terminology and code systems), decided in part 2026-12-06** (owner: "Option 1, India first"; [ADR-064](../engineering/DECISIONS.md), [options](../engineering/DD-022-OPTIONS.md)): **DD-022a** (units on UCUM; FEMME-owned versioned vocabularies with code system, version and mapping status; the original never overwritten) is decided and **unblocks the planning of M2.3**, then M10.1 and M7.4. **DD-022b** (external code systems per domain: labs, conditions and symptoms, medications) stays OPEN and still blocks M5.5's mapping and M16's exchange codes. **Launch jurisdiction: India first** (a frame for DD-041, DD-020, DD-004, which stay OPEN). M2.3 is still Planned; no plan exists yet.

**M2.3 Standardisation and controlled vocabularies (headless backend half).** Plan [M2.3-PLAN](../engineering/M2.3-PLAN.md), **approved and frozen 2026-12-06** (D1–D16 as recommended; SHA-256 `15ca41db535a6fbd30e54500ad0dd498c3383befc61d73988cb762d6c034419a`). A UCUM unit registry with exact conversions and a display block from stored preferences; FEMME-owned versioned vocabularies with entry coding (code, display, system, version, mapping status; the original never overwritten); structured medication dosage replacing the free-text dual source (TD-11) under the strict write rule of D7; three additive migrations with exact backfills; an independent Python reference for the conversions. ADR-032 split applied: HDF-033 and HDF-034 stay as parents with HDF-063 and HDF-065 (M2.3) and HDF-064 and HDF-066 (M16.4, blocked on DD-022b). DD-022b, DD-016 and DD-055 stay OPEN; P0 exception synthetic data only; R-08 open. Status unchanged (Planned). **Stage A built and verified** ([M2.3-STAGE-A](../engineering/M2.3-STAGE-A.md)): exact rational arithmetic, a UCUM unit registry with cited exact factors, conversions checked against an independent Python reference (1 440 cases), the vocabulary framework with seven starter vocabularies; backend unit 1139; **review gate passed 2026-12-06 ("Approve all six"; two changes applied: no bare c, f or u spelling, short ambiguous spellings only within a field of the matching kind, the arbitrary unit shown as "unit (arbitrary)")**; **Stage B built and verified 2026-12-07, see [M2.3-STAGE-B](../engineering/M2.3-STAGE-B.md) (unit codes and mapping on measurements and laboratory results with the exact backfill, display from preferences, units and vocabularies endpoints); Stage C built and verified 2026-12-07, see [M2.3-STAGE-C](../engineering/M2.3-STAGE-C.md) (vocabulary reading of symptom and condition names with the exact backfill, the fertility indicator code); Stage D built and verified 2026-12-07, see [M2.3-STAGE-D](../engineering/M2.3-STAGE-D.md) (structured dose, route, form and reason with the exact backfill, the strict legacy-text write rule, frequency derived from schedules, the reported dose); Stage E built and verified 2026-12-07, see [M2.3-STAGE-E](../engineering/M2.3-STAGE-E.md) (mutation checks 114 of 131 caught with 17 classified survivors, independent probes with two findings recorded as TD-83 and TD-84, measurements, ADR-065 Proposed); **Accepted 2026-12-07** ([record](../engineering/OWNER-DECISION-M2.3.md)): IDN-088, HDF-030, HDF-031, HDF-063, HDF-065, MED-003, MED-006, MED-020 and REP-026 are AC; ADR-065 Accepted; TD-11, TD-83 and TD-84 resolved. **HDF-029 held; HDF-017 and HDF-003 not satisfied** (partial dates on the remaining record types are not done and have no milestone yet). HDF-033, HDF-034, HDF-064 and HDF-066 stay blocked on DD-022b. **M10.1 is unblocked.**

**M2.8 Partial dates on the remaining record types (headless backend half).** Plan [M2.8-PLAN](../engineering/M2.8-PLAN.md), **approved and frozen 2026-12-07** (D1 to D5 and D7 to D10 as recommended, D6 amended: legacy missing dates stay distinct from user-reported unknown; SHA-256 `682359b44294de5b3b6e597688c5830d9d5ebc71844d052f86c9569939563370`). HDF-029, HDF-017 and HDF-003 moved here from M2.3 (statuses unchanged; M2.3 stays Accepted). **M10.1 now depends on M2.8 as well as M2.3**, so it is no longer immediately startable (this supersedes the statement made at M2.3's acceptance). The P0 exception (synthetic data only, R-08 open) extends to M2.8. **Stage A built 2026-12-07** ([record](../engineering/M2.8-STAGE-A.md): date registry over every date column, shared helpers, consumer inventory, baseline); the gate passed 2026-12-07 ("Approve, start Stage B"). **Stage B built and verified 2026-12-07** ([record](../engineering/M2.8-STAGE-B.md): medications, laboratory results, documents). **Stage C built and verified 2026-12-07** ([record](../engineering/M2.8-STAGE-C.md): symptoms, medication reactions). **Stage D built and verified 2026-12-07** ([record](../engineering/M2.8-STAGE-D.md): measurements and blood pressure). **Stage E built and verified 2026-12-07** ([record](../engineering/M2.8-STAGE-E.md): probe, mutation 74 of 84, ADR-066 Proposed); **Accepted 2026-12-07** (owner: "Yes, accept M2.8"; [record](../engineering/OWNER-DECISION-M2.8.md)): ADR-066 Accepted, HDF-029 AC with recorded exclusions. **HDF-017 and HDF-003 stay open** (not decided); TD-86 open. **M10.1 is unblocked** (M2.3 and M2.8 Accepted).

**M10.1 Lifestyle and wellbeing records (headless backend half).** Plan [M10.1-PLAN](../engineering/M10.1-PLAN.md), **approved and frozen 2026-12-07** (D1 to D10 as recommended; SHA-256 `afde1b843b030926e3c51a3cf69df4bacd458fca88d0806c1fbb1765cab7ecc0`). Sleep, activity, food, hydration, mood, energy, fatigue, stress, a private journal and pain on symptoms; a new `WELLBEING` share scope; the journal never shareable; simple food logs only (DD-037 open); **no crisis detection: a release blocker for real users until M3.4**; synthetic data only (R-08 open). Splits: WEL-038 to WEL-045, INP-111 to INP-120. **Stage A built 2026-12-07** ([record](../engineering/M10.1-STAGE-A.md)); **waiting at the review gate** (lists, scales, privacy; G1 to G5) before stage B.
- **Accepted 2026-12-07** (owner: "Accept, then fix R-43"; [record](../engineering/OWNER-DECISION-M10.1.md)): WEL-001, WEL-002, WEL-031, WEL-038, WEL-040, WEL-042, WEL-044, TML-004, INP-111, INP-113, INP-115, INP-117 and INP-119 are AC; ADR-067 is Accepted. **CND-GEN-003, FER-013 and the parent requirements stay open.** R-42 (no crisis support) remains a release blocker. M7.4 is no longer blocked by M10.1.

**M7.4 Cycle-linked symptom and wellbeing logging (headless backend half).** Plan [M7.4-PLAN](../engineering/M7.4-PLAN.md), **approved and frozen 2026-12-07** (D1 to D10 as recommended; SHA-256 `db446190fb9affefa21ba42350e0601053b49c89730a72321f87220ee3bfc09b`). Symptoms, pain and check-ins in the calendar with a cycle day derived from recorded period starts; optional per-day bleeding intensity (DD-013 product decision); no patterns or averages; synthetic data only (R-08 open). Splits: REP-046, REP-047.
- **Accepted 2026-12-07** (owner: "Accept M7.4"; [record](../engineering/OWNER-DECISION-M7.4.md)): REP-005, REP-009, REP-010, REP-012 and REP-046 are AC; ADR-068 is Accepted. **REP-011 (parent) and CND-GEN-003 stay open.** M7.1 and M3.3 remain Tested, not Accepted.

**M2.5 Timeline completion (headless backend half).** Plan [M2.5-PLAN](../engineering/M2.5-PLAN.md), **approved and frozen 2026-12-07** (D1 to D10 as recommended; SHA-256 `8ac6f6f91d7224fad5291529f10d80a2eadc1a8f88b9911fd55188eb5cc25544`). Condition, symptom and domain filters; history address; interactions with clinician, facility and documents; milestones, contraception and allergies; faster query with an equivalence test (budget 50 ms at 160 000 entries). Splits: IDN-101, IDN-102; HDF-027 moved to M4.4. Synthetic data only (R-08 open).

- **2026-12-07 acceptances** (owner: "yes mark its tested requirements accepted too, and accept m3.3 and also m1.6"): **M3.3 and M1.6 Accepted** ([M3.3 record](../engineering/OWNER-DECISION-M3.3.md), [M1.6 record](../engineering/OWNER-DECISION-M1.6.md)); ADR-056 and ADR-058 Accepted; M7.1's tested requirements are AC. **Wave W0 is not marked closed:** its dependent-ownership design checkpoint (before M2.7, M9.1 and M13.2) has not been done and no milestone before M2.7 contains it.
- **Accepted 2026-12-07** (owner: "Accept M2.5"; [record](../engineering/OWNER-DECISION-M2.5.md)): 13 requirements AC; ADR-069 Accepted; TD-92 closed. **TML-010 stays open** (performance targets unset, DD-012); IDN-017 and HDF-020 (parents) stay open.

**2026-12-07 (owner: "Approve G1–G6"):** the dependents ownership design is approved ([DEPENDENTS-DESIGN](../engineering/DEPENDENTS-DESIGN.md), ADR-070). **Wave W0 is closed** (M1.6 and M3.3 accepted; checkpoint done). The M1.5 row above was corrected from "In progress" to "Accepted": a record correction for the acceptance of 2026-12-05 ([record](../engineering/OWNER-DECISION-M1.5.md)). **Obligations carried into later plans:** M2.7 works by subject and actor, adds the subject to audit events and the decider to consent decisions, and refuses closing a sole guardian's account; M9.1 records who granted a permission; M13.2 assembles one subject per request.

