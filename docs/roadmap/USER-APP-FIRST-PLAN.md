# FEMME user app first: plan

Status: **SUPERSEDED on 2026-12-06** by the [backend, intelligence and AI first plan](BACKEND-INTELLIGENCE-AI-PLAN.md) (owner direction: build the backend, intelligence and AI first; leave the frontend). Kept as a record of the frontend track; it was never approved. Nothing was built or changed. Written 2026-12-06 from the [master roadmap](MASTER-ROADMAP.md) (phase P4), the [milestone tracker](MILESTONE-TRACKER.md), the [dependency graph](PHASE-DEPENDENCIES.md) and the repository as it stands.

**The owner's direction (2026-12-06):** build the main user application first; operational and governance work comes after. This plan turns that into an ordered, dependency-checked track and lists what the owner must decide. It does not change any status.

## 1. Where we really are

| Fact [V] | Evidence |
|---|---|
| **The user app has not been started.** `frontend/` holds empty folders only (0 files) and there is no client code anywhere | `find frontend -type f` returns nothing; architecture 05: "No client code exists today" |
| The backend already offers **153 operations across 108 paths** to a user app | `docs/api/openapi.json`: authentication, MFA and sessions (about 20), consent (8), her profile (40), onboarding and module choices (10), cycles (5), symptoms (5), medications with schedules, doses and reactions (20), conditions (5), health events (5), measurements (10), reproductive observations (5), laboratory results (4), documents (9), cycle predictions (2), timeline (2), record registry (1) |
| P4 (web app v1) and all six web milestones are **Planned**: M4.1 to M4.6 | Tracker rows 41 to 46 |
| **Gate G1 (internal alpha, synthetic data) is the P4 exit** and needs P0, P1 (M1.1 to M1.3), M2.1, M2.6 and P4 | Master roadmap §2 |
| The backend foundations G1 needs are **done**: M1.1 to M1.4 Tested, M1.5 Accepted, M2.1, M2.2, M2.6 Accepted | Tracker |
| Governance (P3) is far enough along for a first app: M3.1 Accepted, M3.3 built and verified | Tracker, results records |
| GitHub Actions has **never run** (M0.3 Implemented, exception P1) | Tracker |

**Implication.** G1 is reachable without any further operational or governance milestone. The only backend work on its path is small and specific (§4). The long poles (M2.7 full data rights, M3.2, M3.4, M3.5, P6) are Gate **G2** work, for real users, and can follow the app.

## 2. What "the main app" is in this plan

**v1 = phase P4 = Gate G1:** a real, accessible Next.js web application, responsive on mobile browsers, over the existing APIs only. Capabilities (P4 row 3): sign-in and account security, onboarding, profile, consent centre, records, timeline, dashboard and quick log, data rights, security centre. Native mobile apps (P15) follow later; PLT-026 is met in v1 by responsive web.

**Journeys demonstrated at G1 on synthetic data:** J1 (first use), J2 (track periods and see estimates with limitations), J9 (control: export, correct, delete, revoke, reset). **J3 and J4 are reduced** because their full forms belong to later phases (condition modules are P10; document evidence review is M5.4): see decision U8.

**Deliberately not in v1** (keeps the "no clinical content before governance" principle): education or medical content, condition modules, AI, insights, sharing with doctors, notifications, mobile apps. Every screen is backed by an endpoint that exists or by one small backend item named in §4.

## 3. The ordered track

Legend: size S, M or L (relative); every milestone follows the standing workflow: audit first, plan with owner decisions, staged build, mutation and accessibility checks, full verification, records, no status move without approval.

| Order | Milestone | Needs first | Scope (tracker and P4) | Size |
|---|---|---|---|---|
| **0** | Housekeeping before the app starts | none | Decide U1 to U4; commit the finished M3.3 work (or park it, U2); close the M1.6 status question (U3) because M4.2 depends on M1.6 | S |
| **1** | **M4.1 Web foundation** | M2.6 ✔, M1.1 ✔, ADR-014 and DD-042 decided | Next.js app and workspace, design system with accessible tokens, API client generated from the OpenAPI document, sign-in, registration, email verification, password reset, MFA and session handling, application shell and navigation exposing the eight ecosystem areas, i18n scaffolding, axe and Playwright in CI. FND-020, PLT-001, PLT-020, PLT-022 to PLT-026, NFR-004, ANL-040 | L |
| **2a** | **M4.2 Profile, onboarding and consent UI** | M4.1, M1.3 ✔, **M1.6** | Journey and module selection, step prompts with skip, postpone and stop, the profile sections, the consent centre with per-purpose explanation and the consequence of refusal (CON-008). CON-008, IDN-014, IDN-089, PAH-041, PAH-054 | M |
| **2b** | **M4.3 Core record UIs** | M4.1 | Forms for every existing record API: cycles and reproductive observations, symptoms, medications (schedules, doses, reactions), conditions, events, measurements, laboratory results, document upload and list. REP-001, INP-030, INP-031 | L |
| **3** | **M2.5 Timeline completion** (backend) then **M4.4 Timeline UI** | M2.1 ✔; M4.1 | M2.5: filters by condition and symptom, corrections visible (TML-012, TML-013 and the rest). M4.4: filters, provenance and verification per entry, drill-down to the source record, accessible charts with table alternatives. PLT-021, TML-015, TML-017 | M + M |
| **4** | **M4.5 Dashboard v1 and quick logging** | M4.3 | Default dashboard, customise and reset (PAH-022: one small table and endpoints), one- and two-tap logging for symptoms, period start and end, medication taken. INP-001, INP-010, INP-011, INP-013, INP-014, MED-023, PAH-022, PAH-026, PAH-052, IDN-013, IDN-086 | M |
| **5** | **M4.6 Data rights and account UI** | M4.1, **M2.7** | The security centre (sessions, MFA, lockdown: all APIs exist) can ship first; export, deletion and closure need M2.7. DAT-001, DAT-020, DAT-040 | M, plus M2.7 |
| **G1** | **Gate G1: internal alpha** | all of the above | Playwright journeys J1, J2, J9 (and the reduced J3, J4) on synthetic data; axe checks; manual screen-reader audit; Core Web Vitals budget | demo |

**Parallelism.** After M4.1, M4.2 and M4.3 are independent and can run side by side in separate sessions (separate worktrees). M2.5 (backend) can run while M4.2 and M4.3 are built. M4.6's security-centre half does not wait for M2.7.

**The only unavoidable operational dependency is M2.7**, and only for the export, deletion and closure half of M4.6. The [M2.7 plan](../engineering/M2.7-PLAN.md) has a review gate after export, so the export can reach the app before deletion is built (U10).

## 4. Backend items the app needs (to be verified in each milestone's audit)

These are hypotheses from the requirement tables and the OpenAPI document; each milestone's first step is a read-only audit that confirms or removes them. The P4 risk is scope creep, so the rule is: **a screen exists only if an endpoint exists, or the endpoint is a named item below.**

| Item | Where | Why |
|---|---|---|
| Timeline filters by condition and symptom | M2.5 (planned) | TML-012, TML-013; the timeline UI filters |
| Dashboard customisation table and endpoints (basic `/experience` customise and reset) | M4.5 | PAH-022 (P4 spec rows 8 and 9) |
| An account summary for the shell ("who am I") | M4.1, if absent | The OpenAPI document shows no `/auth/me`; the profile overview may serve |
| Export, deletion, closure, deactivation | M2.7 (planned) | M4.6 |
| Cookie and CORS behaviour for a browser client | M4.1 audit | The refresh token is an httpOnly, SameSite strict cookie scoped to `/auth`: the web app and the API must be **same-site**; credentials mode and allowed origins need a browser-level test |
| `Cache-Control: no-store` on health routes and a CSP for the web app | M4.1 | P4 security row |
| A password or email change flow, if the security centre needs it | M4.6 audit | Not in the OpenAPI document today |

## 5. Frontend architecture (from architecture 05, proposed)

- `frontend/web` (Next.js App Router, TypeScript strict, Tailwind), `packages/ui` (accessible components and tokens), `packages/api-client` (generated from `docs/api/openapi.json`, with a CI drift check like the backend's).
- Access token in memory only; silent refresh through the cookie; **no health data in localStorage or any CDN or ISR cache**; no third-party trackers; privacy-safe error reporting (no names or health values in breadcrumbs).
- Component tests (Vitest and Testing Library), contract tests against the generated client, Playwright journeys against a seeded backend, axe in CI, a Core Web Vitals budget.
- English only at G1, with message catalogues from day one (DD-044).
- Every new dependency is pinned and audited (the R-20 caveat applies to a new ecosystem): the first milestone records the audit.

## 6. Safety and content rules for the app

- **No medical content in v1.** Process text only (labels, help, empty states). Estimates (cycle predictions already in the backend) appear as "estimate from your own entries" with their limitations, never as advice.
- UI copy for estimates and disclaimers needs clinical review under P4 row 13, and clinical reviewers do not exist yet (DD-047, R-33). Until they do, copy is owner-reviewed and recorded as a debt item (the TD-69 pattern), with a one-place copy catalogue so the later review is a single pass.
- Synthetic data only until Gate G2 (R-06: stored documents are unencrypted; R-27: lawful basis is open). The P0 exception covers the app work.

## 7. What pauses, what does not

| Pauses until the G1 demo | Why it can wait |
|---|---|
| M3.2, M3.4, M3.5 (content workflow, safety rules, packs) | No content in v1; G2 work; M3.4 also needs DD-045 |
| M2.7 beyond the export stage | Only M4.6's deletion half needs it |
| M6.x (assessment, backups, incident response, DPDP, observability) | G2 work; **must happen before any real user**, so it stays on the roadmap |
| The formal M3.3 acceptance audit | Built and verified; acceptance can follow |
| M2.3, M2.4, P5 to P20 | Not on the G1 path |

**Does not pause:** the standing safeguards (audit-first, synthetic data, no status move or commit without approval), keeping the records current, and fixing any genuine defect found in finished work.

## 8. Risks

| Risk | Mitigation |
|---|---|
| Scope creep into later-phase features (P4 risk 20) | The §4 rule; each milestone's audit lists the endpoints it uses |
| No frontend code, design assets or brand exist (`frontend/public` is empty) | U7: a neutral, accessible, token-based design system the owner can restyle |
| Browser auth and cookie behaviour untested against this backend | M4.1 audit plus a browser-level test before any screen depends on it |
| Accessibility is expensive to retrofit | axe in CI from M4.1; the design system carries the WCAG 2.2 AA checks |
| A new dependency ecosystem and supply-chain exposure | Pinned, audited, minimal; recorded in M4.1 |
| CI has never run | The local verification script gains frontend steps; the CI workflow gains them too |
| Reaching G1 and being mistaken for "ready for users" | G1 is synthetic data only; G2 needs P6 and M2.7 (§7) |

## 9. Definition of done for the user app (Gate G1)

M4.1 to M4.6 each meet the standard exit gate with the accessibility audit; Playwright journeys J1, J2, J9 and the reduced J3 and J4 pass on synthetic data; axe has no violations; a manual screen-reader audit is recorded; the owner runs the demo; the records, risks and decisions are current. Acceptance is the owner's alone.

## 10. If approved: what happens first

1. Record the decisions below in the tracker and the task log.
2. **M4.1 stage 0, read-only:** audit the repository layout, the OpenAPI document's fitness for client generation, and the cookie and CORS behaviour from a browser; list the exact endpoints M4.1 uses; propose ADR-014.
3. Write the **M4.1 plan** with its owner decisions (design system, navigation model, auth UX); build only after you approve it, as for every milestone so far.

## 11. Owner decisions needed

| # | Decision | Recommendation |
|---|---|---|
| U1 | **Lift the standing "no frontend" constraint** for the user-app track and reorder the work as in §3 and §7 | Approve |
| U2 | Commit the verified M3.3 work now as a feat and docs pair and park its acceptance audit (otherwise it stays uncommitted while the app starts) | Approve |
| U3 | Close the M1.6 question (the "1 failed task" and the status move), because M4.2 depends on M1.6: I re-check M1.6 and bring the status decision to you | Approve |
| U4 | **ADR-014 workspace layout:** a pnpm workspace at the repository root for `frontend/web`, `packages/ui` and `packages/api-client`, with `backend` left standalone so the verified setup is not disturbed | Approve |
| U5 | Stack of §5: Next.js App Router, TypeScript strict, Tailwind, a server-state query library, Vitest, Playwright, axe | Approve |
| U6 | **DD-042 browsers and devices:** the last two versions of Chrome, Safari, Firefox and Edge, iOS Safari and Android Chrome | Approve |
| U7 | **Design direction:** either you supply brand assets (logo, colours, type, illustrations) or I build a neutral, accessible, token-based design system that you restyle later | Neutral system first |
| U8 | **G1 versions of J3 and J4:** J3 = conditions, symptoms and medications without condition modules; J4 = upload and see processing status and extracted observations, with the full evidence review UI left to M5.4 | Approve |
| U9 | Copy rule of §6: process text only, owner-reviewed, an estimate label with limitations, one copy catalogue, a debt item for the later clinical review | Approve |
| U10 | Owner review gates: after M4.1 (a running app and design system), after M4.3, and at the G1 demo; M2.7 delivers export before deletion | Approve |
| U11 | Same-site deployment: web and API under one registrable site, so the refresh cookie works without changing its security attributes | Approve |
| U12 | English only at G1 with i18n scaffolding (DD-044) | Approve |
| U13 | Renew the documented P0 exception for the app track: synthetic data only until G2 | Approve |
