# H4 stages: appointments, visit preparation and wellness (A and B built; C and D not started)

Plan: [H4-PLAN](H4-PLAN.md). Branch `feat/h4-wellness` (from `4c22da4`), **nothing committed**.

## Stage A: appointment notes, preparation brief, reminders
| Item | What exists |
|---|---|
| Notes | `health/appointments/:appointmentId/notes` (list by kind, create, change with `expectedRevision`, delete), table `AppointmentNote` (kinds QUESTION, VISIT_SUMMARY, FOLLOW_UP, MEDICINE_CHANGE; 500 characters; at most 100 per visit), migration `20261222090000_appointment_notes` with rollback script; owner, appointment and kind never change |
| Brief | `GET health/appointments/:appointmentId/preparation`: her questions, open follow-ups from earlier visits, symptoms (counted, set-aside copies left out), weight, blood pressure, glucose, active medicines, scan and lab reports, since her last attended visit or the last 90 days; closes with a note that nothing says a value is normal and not to wait if worried |
| Reminders | `AppointmentsProvider` now also reads planned visits from the appointment record (`AppointmentsService.upcoming`, `revisions`); a visit that is attended, cancelled or moved withdraws the item; only the date is carried |
| Registrations | health-record registry, dates, data rights, export, idempotency, capability matrix (table and module `appointments`), duplicates, timeline coverage (off the timeline, stated reason), chat coverage (ON_SCREEN_TOOL, UPDATE_BY_FORM, DELETION), set-aside readers, every-table helper, record-revision case, DATA-INVENTORY, OpenAPI (333 paths) |

## Stage B: wellness content
42 items in `cli/demo-data/wellness-content.ts`, loaded and gated by the demo loader and `demo-check` (published content now 110). Served by `GET /content/:key?language=en`. Each item ends with when to get help, then "not medical or mental healthcare", then the demonstration notice. Sources are public NHS and WHO pages; **their addresses were not checked online**.

## Proof
- Unit: full suite 244 files, 3,545 passed, 1 skipped; new `wellness-content.spec.ts` (11) and provider cases.
- E2E: `appointments` 7, `proactive-engine` (new cases), `demo-foundation` and `demo-women` 30 of 30 (intelligence service version 0.4.0 matched, same token), record revisions, export and data-rights conformance pass.
- **Safeguard removals, one at a time, all caught after two tests were added** (13 for A, 10 for B). Four first survived (last visit counted without attending; set-aside symptoms counted; cancelled visit reminded; a far-ahead visit reminded in the e2e); tests added, then caught.
- tsc clean; schema diff none; trace and threat model 0 problems; lint: no warning in new files.
- **Full e2e: 25 failed of 3,107 before one fix.** One cause is H3's: `term-coding` hardcoded `termVersion: 1` after the vocabulary bump to 2 (expectation updated, now passes). The rest are the known H1 gap (no rollback script for `20261220230000_lifestyle_insights_consent`, about 46 rollback tests) and H1 expectations (`consent-bootstrap` 15 purposes, cross-condition sleep, `personalisation-evaluation`; the last was not investigated). None involves H4 behaviour.

## Open
ADR-120 is Proposed. Demonstration wellness content is not clinically reviewed. Reminders for supplements rely on M8.2 medication reminders when she schedules them. Owner decision on the hackathon date is still unknown.

## Stage C: lifestyle summaries, goal progress, regular summaries
| Item | What exists |
|---|---|
| Module | `modules/lifestyle-summary/` (no table, nothing stored): `GET health/lifestyle/activity-consistency?days=`, `/observations?days=`, `/goal-progress`; periods 7, 14, 30, 60, 90 (default 30), a bad period gives 400; owner-only |
| Reading | Pages through the existing log services (at most 20 pages, `incomplete` is stated if cut); her own day in her time zone; an undated entry is counted as undated, never placed on a day; active days count each day once; no target is set and the note says a day with nothing recorded is not a missed day; sleep average only as she wrote it |
| Goal progress | Counts her own records made in the last 30 days for each goal she holds (cycles, symptoms, documents, appointments, medicine doses, sleep, activity); set-aside copies are left out; PLAN_PREGNANCY and OTHER have no count; sleep and activity go through the wellbeing service because only that module may read those tables |
| Proactive | `GoalsProvider` (GOAL_PROGRESS, at most 3 per pass, only for goals with a record, withdrawn when the goal is archived or its revision changes); `SummarySchedulerProvider` (PERIODIC_SUMMARY, class USER_REQUEST, only when she has chosen `summary.everyDays` 30, 60 or 90; default OFF; withdrawn when the choice changes or turns off); `prepareSummary` makes a draft only, never approves or shares it |
| Registrations | capability matrix module row, set-aside readers, preference registry, proactive module, app module |

## Stage D: M8.4 separation of safety guidance from engagement (tests only)
No new table, route or behaviour. The two paths were already apart; this makes it a rule that fails a test.
| Guard | What it says |
|---|---|
| Source (`safety/__tests__/safety-separation.spec.ts`, 14 tests) | The safety module imports no engagement, onboarding, email, prediction or analysis module and names none of 23 engagement tables; no engagement module imports safety; only the proactive store reads safety notices (find only, dates, level and record, never the guidance) and nothing writes them but safety; safety writes no notification |
| Content | No notification template, proactive wording (four languages), reason text or engagement source file carries a safety rule key, a guidance key or a level word; no rule or guidance key can be a notification type |
| Behaviour (`test/safety-engagement-separation.e2e-spec.ts`, 19 tests) | With every control turned against her (categories paused, long snooze, quiet hours all day, daily limit 1, check-ins paused, medicine reminders paused, proactive off), a matching symptom, glucose reading, heavy period or low mood check-in still brings its `safety` block in the same answer, in four time zones; a warning writes no notification or delivery and counts toward no limit; turning controls back on changes nothing |
Rules are synthetic, as in M3.4's own tests; no real rule is created and no notification channel for warnings is built (decisions 6 and 7 of the M8.4 plan).

## M3.5 (signed condition and life-stage packs): audited, deferred
It needs a signed pack store and a change to `ConditionCatalogue.release()`, which sets `packApproved=false`, and it depends on DD-047, which stays open. The seven condition and life-stage modules already run in preview in the demonstration, labelled not clinically reviewed. A signed store would be a governance subsystem the demonstration does not need. Nothing built; the milestone status is unchanged.

## Proof for C and D
- Unit: full suite 246 files, 3,573 passed, 1 skipped; tsc clean; OpenAPI regenerated (336 paths) and checked; trace and threat model 0 problems; lint: no warning in new files.
- E2E: `lifestyle-summary` 6, `proactive-engine` and `proactive-routes` 59, `safety-engagement-separation` 19, `safety-checks`. **Full e2e: 3,134 passed, 1 failed of 3,136.** The one failure, `findings-store-migration` (conformance list), was an expectation gap from H3 and H4: visits, visit notes, plan items, contractions, feeding entries and movement sessions keep an edit history but are not analysis inputs. They are now listed as excluded, as the earlier non-input tables are; the file then passes 57 of 57. No application code changed.
- **Safeguard removals, one at a time, all caught after two were strengthened**: 16 for C (another woman's data, set-aside copies, a goal with no records, an archived goal, more than three goal items, a changed summary choice, any number of days, the period range, UTC instead of her zone, hidden truncation, early paging stop, the missed-day note, undated placement) and 14 for D (11 source and content joins, plus 3 behaviour joins: a paused category, quiet hours, a notification written for a warning). The archived-goal removal first survived; the direct `goalStates` test was added. One removal for D first survived only because the mutation row was malformed (missing columns); fixed and caught.
- A defect found in passing, not changed: `EvaluationService.load` takes `MAX_WOMEN=5000` rows with no ordering, so it silently truncates (the scratch database had 12,500 outcome rows). Reported to the owner.
