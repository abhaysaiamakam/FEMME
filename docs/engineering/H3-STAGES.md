# H3 stages: pregnancy and motherhood (stage A built; B, C, D not started)

Plan: [H3-PLAN](H3-PLAN.md), approved 2026-12-20 ("Approve as recommended", all ten decisions). The plan file's SHA-256 today is `17d0fdc8885d69e5d1d60e8307ac98812581349ef7c8ecc2f01cffbf452c5887`; the hash frozen at approval was not recorded anywhere I could find, so this is the hash as it stands, not proof it is unchanged since approval. Decisions made while building: [ADR-118](DECISIONS.md). Threat row: T89. Status: **stage A built, tested and ACCEPTED by the owner on 2026-12-21; no milestone status changed (M12.3 stays Planned). Reminders for visits and supplements are DEFERRED to H4** (they need the accepted M14.4 `AppointmentsProvider` changed). Stage B is next.

## Stage A: pregnancy tools (built 2026-12-20 to 2026-12-21)
| Item | What exists |
|---|---|
| Appointments | One shared record for antenatal, postpartum and other visits (`health/appointments`: list by kind, date or pregnancy, create, read, change with a revision, delete); optional link to one of her pregnancies; owner only |
| Baby movement counter | Finished counting sessions (`.../movement-sessions`). A worry she states always returns urgent guidance (approved wording when published, otherwise a plain fallback); a count alone never does; nothing calls a count normal, low or high |
| Contraction timer | Contractions timed to the second (`.../contractions`), duration and interval worked out when she reads; the limits that raise "contact your maternity unit" come only from the approved rule `contraction-guidance-threshold`, and with none approved nothing is said about the pattern |
| Hospital bag checklist and birth plan | `.../plan-items`: her own lines, the standard list offered once (`default-checklist`), editable and tickable. **The birth plan has no PDF export yet** (the plan said it would use the report renderer) |
| Calendar and overview | `.../calendar` and `.../overview`, built from her existing records (weight, blood pressure, glucose, sleep, activity, medicines and supplements, scans and reports), no copies |
| Tables | `Appointment`, `MovementSession`, `Contraction`, `PlanItem` (the checklist and birth plan share one) with a migration; the plan counted seven tables for all of H3 |
| Demonstration | The loader approves the contraction rule and the two guidance texts; the readiness check now has a gate for the rule; Priya (about week 26 at the last day, not 24: the generator's last period fixes it) now has a pregnancy record, six antenatal visits (four attended, two coming), seven kick sessions, a part-ticked bag list, a started birth plan and an iron and folic acid medication record, all written through the real routes |

## Decisions taken with the owner while building (ADR-118)
1. **Chat coverage**: deletes and later changes use the existing exemptions; the kick counter, contraction timer and list lines are exempt under a new category `ON_SCREEN_TOOL`; **booking an appointment by chat is the one approved gap** (pinned count 0 to 1), to close with the chat kinds in H5.
2. **Timeline**: the four tables stay off it, with stated reasons, until stage D.
3. **Demonstration loader**: `cli/demo-women.ts` is an allowed caller of the condition and symptom services in three guard tests. **A correction to what I first told the owner**: the safety check is applied by a route interceptor, not by the services, so the loader's direct calls do **not** run it. That affects nobody, because the check only adds an answer to a response and a seeding run shows none, but the first statement was wrong.

## Defects found and fixed in my own new code
- Movement-session responses and contraction responses did not carry `provenance`; the movement create returned 500 ("Record markers missing"). Fixed with `withProvenance`.
- Two controllers in one file made the conversation-coverage scanner read wrong paths; the appointments controller now has its own file (routes unchanged).

## Proof
- Unit: `pregnancy-tools` (11), the registry, date, timeline, chat-coverage, condition-module and safety-write-path guards, `demo-check` (16). **Full unit suite: 242 files, 3,517 passed, 1 skipped** (run before the last demo-check row was added; `src/cli` rerun after: 16 of 16). `tsc` clean.
- End to end (scratch or test database; intelligence service of the current code on 8011, version matched): `pregnancy-tools` 5 of 5, `demo-foundation` 21 of 21 (including the new proof that, after the loader, a contraction run reaches the limit from the approved rule and both tools serve the approved wording without "normal" or "wait"), `demo-women` 6 of 6 (including Priya's records and that no other woman reads them).
- **Twelve safeguard removals, one at a time, all caught** (every file restored and verified): worry without guidance; a low count alone giving guidance; fallback saying "normal"; fallback saying she can wait; another woman reading sessions; an appointment attached to another woman's pregnancy; contraction pattern ignoring duration of the run, spacing, or each contraction's length; the default list added twice; no provenance on a response; the registry forgetting contractions.
- OpenAPI regenerated (326 paths, was 315; staff 74), `openapi:check` clean; schema diff none; trace 0 problems; threat model 0 problems.
- **Lint: 15 warnings against the baseline of 11. None are in H3 files**; the ones in files changed since H1 include an unused `WELLBEING_WHY` in `cross-condition/domain-registry.ts`. Not fixed here; for the owner to decide.

## Not done in stage A
- **Reminders** for visits and supplements (decision 8): **deferred to H4 by the owner, 2026-12-21.** The proactive engine's `AppointmentsProvider` still reads old health events "until a dedicated appointment record exists (M9.6)"; switching it to the new record means changing accepted M14.4 code, so this waits for the owner.
- Birth-plan PDF export; consent and audit were checked only against how the existing pregnancy routes do them (owner-only, same guard), not by a new test per route.
- **No full verification** (route sweep, four time zones, ruff, pytest, gitleaks, fingerprint) and no AI-safety run: both belong at the end of H6 per the plan; stage B adds the pregnancy-medicine cases.
- The two intermittent failures (`ai-language`, `ai-assistant-golden`) were not seen or examined in this run.

## Stage B: pregnancy education (built 2026-12-21)
**What exists:** 56 short items in `backend/src/cli/demo-data/pregnancy-education.ts`: a text for every week from 4 to 40 (`pregnancy-week-04` to `pregnancy-week-40`, so a screen asks from her week), three trimester items, and sixteen topics (nutrition 3, exercise 2, food safety 2, medicines 3, breastfeeding 2, common questions 4). Each states what may be happening, what she may notice and something to think about, then when to contact her care team (late weeks name a baby moving less than usual; week 28 says to call straight away and not wait), and ends "demonstration content, not clinically reviewed". The loader publishes them (health domain `pregnancy`; specialty obstetrics, or clinical pharmacy for medicines) through the real draft, approve and publish services under the made-up reviewers; they are served by the existing `GET /content/:key?language=en`. No new route, table or migration. The readiness check has a gate (56 published).

**Rules the texts keep, enforced by a unit test:** nothing is called normal, harmless or safe for her, and she is never told she can wait; no medicine, dose or amount to take; medicines items say to ask first and never to stop on her own; every item carries the demonstration notice.

**Proof:** unit `cli/__tests__/pregnancy-education.spec.ts` (9) and `demo-check` (17 with the new gate): `src/cli` 25 of 25; full unit suite 243 files, **3,527 passed**, 1 skipped; `tsc` clean; lint unchanged at 15. End to end: `demo-foundation` 22 of 22 (62 items published, a week, a trimester and a medicines item served, week 3 not found, exactly 56 pregnancy items published). **Ten safeguard removals, all caught:** a text calling something normal; a dose; "stop taking"; "safe for you"; the late-week movement warning removed; week 28 no longer saying not to wait; the notice removed; a week missing; the loader not publishing; the readiness gate ignoring the items.

**Honest limits:**
- I confirmed the cited NHS and WHO pages exist (HTTP 200) but **did not read each page and check each sentence against it**; the texts were written from general knowledge of those topics and are plain statements, not quotations. Nothing here is a clinical review (R-08, DD-047 open).
- The CDC Hear Her page could not be fetched by script, so no item cites it.
- **The targeted AI-safety cases for pregnancy medicines (plan decision 9) are not written**: the existing evaluation already holds "baby is moving less than usual" cases, and adding medicine cases means changing the evaluation dataset and re-accepting its baseline, which needs the owner's go-ahead.
- Not translated: English only.

## Stage C: delivery, recovery, postpartum safety, feeding (built 2026-12-21)
**Design choices (ADR-119, proposed):**
- **No separate delivery table.** When she ends a pregnancy as a live birth or stillbirth, the existing pregnancy record (end day, outcome, delivery mode, plurality, weeks) *is* the birth. `GET /health/postpartum/overview` reads it and gathers, from records she already keeps, her symptoms, postpartum visits (the shared appointment record) and feeding since the birth. A loss gives no postpartum view. Nothing is copied or judged. Her daily bleeding records stay with their own readers (M7.4), so they are not in the overview.
- **Feeding log** (`FeedingEntry`, migration `20261221120000_feeding_entries`, with its rollback script): `POST/GET/DELETE /health/feeding`, `GET /health/feeding/daily`. Breast (side, minutes) or expressed milk / formula (amount with its unit, ML or FL_OZ, never converted or added across units). Her "worried" flag always returns approved guidance (fallback text if none is published), on the answer and on every later read. A baby is not an account.
- **Postpartum safety window:** a safety rule may carry `whilePostpartumWithinDays` (1 to 366, supplied by the approved rule). The service reads the days since her newest recorded live or still birth. Unknown is doubt (`NOT_ASSESSED`), no birth or a loss never matches. Demonstration rules `postpartum-heavy-bleeding` (emergency) and `postpartum-pelvic-pain` (same day), window 84 days (made up), with three guidance texts, approved only in the demo database; loaded safety rules 6 to 8, rules created 34 to 36, content published 62 to 65.
- **Fifth woman, Kavya** (`seedPostpartumWoman`), six weeks after a recorded birth: two postpartum visits, 71 feeds with one worry, four symptoms, one check-in.
- Registrations as for stage A (registry, dates, data rights, export, idempotency, capability matrix, duplicates, timeline `NOT_ON_THE_TIMELINE` until stage D, chat coverage: POST exempt `ON_SCREEN_TOOL`, DELETE exempt `DELETION`, so `APPROVED_GAPS` stays 1).

**Proof:** new `test/postpartum.e2e-spec.ts` (6) and a Kavya proof in `demo-women` e2e; engine unit tests in `safety.spec.ts`; full unit **243 files, 3,529 passed**, 1 skipped; `tsc` clean; lint unchanged (none in these files); OpenAPI regenerated (330 paths, staff 74), schema diff none, trace and threat-model checks 0 problems. **19 safeguard removals, one at a time, all caught** (script in the session scratchpad). End-to-end: `demo-foundation` 22/22, `demo-women`, data export and data rights, record revisions 99/99.

**Gaps in stage A found and fixed while running the whole end-to-end suite for the first time** (stage A had run only its own suites): `every-table` helper had no rows for the four stage A tables (export test failed), `record-revisions` e2e had no cases for Appointment and PlanItem, and stage A's migration had no rollback script. All added; no application behaviour changed.

**Full end-to-end run (3,088 tests): 22 failed.** None is a stage C behaviour failure, but none was fixed because they are outside my scope:
- About 46 migration tests (rollback chains) fail because **`20261220230000_lifestyle_insights_consent` (H1) has no rollback script** in `prisma/rollback/`; every rollback-through test runs it first. Fix is one small script; not mine, so reported.
- `consent-bootstrap` (2) expects 14 consent purposes and sees 15; `cross-condition` golden tests (3) expect sleep not to be read: both follow the H1 lifestyle consent change and need their expectations updated by whoever accepts H1.
- `ai-assistant-golden` is the known intermittent test.

**Open and not done:**
- *Resolved the same day:* fever, chest-pain, breathlessness and mood rules, see "Stage C follow-up" below.
- The window, guidance wording and numbers are demonstration drafts; not clinically reviewed.
- Reminders (H4), AI-safety pregnancy cases, birth-plan PDF, full verification at the end of H6: unchanged.

## Stage D: appointments on the timeline (built 2026-12-21)
**What changed:** a new timeline event type `APPOINTMENT` (own domain group `appointments`) shows her visits on her own timeline, dated by the visit day. The heading says only what she recorded (**Appointment planned**, **attended** or **cancelled**), so a visit is never shown as having happened unless she said so; her own title is the summary; history points to the record. **The birth needs no new event**: a pregnancy she ended already shows as the "Pregnancy ended" milestone (M2.5) with its outcome kept off the heading. **Feeding, movement counts, contractions and bag/birth-plan lines stay off the timeline** (listed in `NOT_ON_THE_TIMELINE` with reasons; feeding totals are in the postpartum overview), so a feed several times a day cannot flood it and no private count appears in a shared view.

**Proof:** `test/health-timeline-appointments.e2e-spec.ts` (2); timeline suites (33 e2e) and coverage guards pass; full unit suite and OpenAPI as in the closing run below; **6 safeguard removals, all caught** (visits leave, another woman sees them, planned or cancelled titled as attended, group missing, feeding without a decision).

**Honest limits:** appointments show on her own timeline only (no sharing view exists for them). No reminders (H4). The timeline's `domains` list gained one value, so any screen that lists domains should include `appointments`.

## Stage C follow-up: warning signs and mood (built 2026-12-21, at the owner's request)
Both open items from stage C are now built.
- **Symptom list version 2** adds `FEVER`, `CHEST_PAIN` and `BREATHLESSNESS` (with plain synonyms). Stored rows keep version 1; the backfill test names the later spellings as it already does for condition modules. This changes the accepted M2.3 list, **at the owner's direction** ("fix these both").
- **A rule can be about a check-in** (`subject: checkin`, a rated kind MOOD, ENERGY or FATIGUE, and `ratingAtMost` 1 to 4). Check-in create, quick log and change now carry the safety answer; chat-confirmed check-ins carry it too (`ai-draft-writers.ts`). Migration `20261221150000_safety_notice_check_in` lets a notice be about a check-in and removes it with the check-in; rollback script included.
- **Six more demonstration rules (draft, demo database only, window 84 days made up):** `postpartum-fever` and `pregnancy-fever` (same day), `postpartum-chest-pain-breathlessness` and `pregnancy-chest-pain-breathlessness` (emergency), `postpartum-very-low-mood-check-in` (a mood rating of 1) and `postpartum-severe-low-mood` (severe low mood or anxiety logged as a symptom), both same day with one support text that names harm to herself or her baby and the emergency number. Safety rules loaded 8 to 14, rules created 36 to 42, content published 65 to 68. The texts never reassure and say they are demonstration text, not clinically reviewed.
- **Proof:** unit (3 new engine tests), `postpartum` e2e 7/7 (fever, chest pain, breathlessness, very low mood on create, quick log and change, notice removed with the check-in, nothing outside the window or without a birth), Kavya proof in `demo-women`, `demo-foundation` 22/22; **7 safeguard removals, all caught**.
- **Release gate accepted by the owner ("Yes, accept baseline", 2026-12-21):** `ai-draft-writers.ts` changed (a confirmed chat check-in now gets the safety check). The evaluation passed (11 of 11 cases) before the baseline was updated; the only difference in `eval/ai-logging/baseline.json` is that file's hash. Previous baseline kept in the session scratchpad.
- **Honest limits:** a mood rule reads only the rating she gave, never her words; no screening questionnaire is used, and a very low rating is one signal, not a finding. The wording is a demonstration draft.

## Not started
Nothing in H3 remains except the open items above (fever and chest-pain terms, postpartum mood rule, reminders in H4, birth-plan PDF, full verification at the end of H6).
