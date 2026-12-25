# H5 plan: FEMME AI at full strength, and the remaining backend, AI and intelligence work

Status: **owner decision 2026-12-21: H6, H7, H8, H9, H11 and H12 are deferred; H10 is to be discussed; H5 started.** (Plan below kept as written; only H5 is in force.) Written 2026-12-21 after the owner asked to finish H5 without the model key and then the rest of the backend, AI and intelligence work, so that frontend can be discussed next. The key is pasted later by the owner (never written by Claude); everything here is built and tested with the fake provider.

## What exists (audit)
AI platform, orchestrator, assistant, conversation store, memory, safety layer, controlled actions, chat logging for every domain (M13.10 build complete), voice module (M13.8 deferred), golden tests, a live evaluation test that skips without a key. Sharing has a `SharePermission` table only. No code for: access codes, specialist directory, integrations, behaviour signals, community, dependents and guardians, offline sync.

## H5: AI at full strength, no key needed
| Stage | Builds |
|---|---|
| A. The nine specification questions | A fixed question set from the specification, run for the four demonstration women with the fake provider; each answer must be grounded in her records, show its sources, say when records are too few, carry no diagnosis or prescription; a regression test and a runnable report |
| B. Appointment preparation and report explanation as controlled actions | FEMME AI prepares the visit brief (H4) and explains a confirmed lab result in plain terms, from her records only; no value unconfirmed is explained as fact |
| C. Chat logging check for the demonstration women | Every domain logged by chat through confirmation, never saved silently, in four languages where wording exists |
| D. Key-ready evaluation | One command that runs the live evaluation against a real model once the owner has pasted the key, with the spending cap, a results file and no key ever printed; until then it refuses cleanly |

## Remaining backend, AI and intelligence waves (proposed order; each built, verified, shown, then accepted)
| Wave | Content | Spec section | Notes |
|---|---|---|---|
| H6 | Sharing with a clinician: doctor-ready summary, six-digit access codes, purpose and record scope, expiry, revocation, access history (M9.1, M9.2) | 13 | Consent and audit heavy; the strongest remaining vision item |
| H7 | Specialist directory and nearby discovery, with verification status, source and date (M9.4, M9.5) | 13 | Synthetic directory only; nobody is labelled verified without evidence |
| H8 | Integration framework, simulated HealthKit and Health Connect import, FHIR import and export, wearables (M16.1 to M16.4); behaviour signals and personal baselines (M17.1, M17.2) | 18, 20 | Simulated sources, labelled as such; ABDM (M16.5) stays blocked |
| H9 | Dependents, guardians and baby records: vaccination and growth (M12.6) | 2, 7 | DD-003, DD-004, DD-020, DD-021 are open: needs your decisions |
| H10 | Offline sync with safe conflict resolution (M15.3), image observations (M15.5), voice companion (M13.8) | 16, 20 | Voice and images need the key to be fully shown |
| H11 | Community, friends, messaging, partner mode and trusted-person sharing, with moderation and anonymity (M18) | 19 | Largest and most privacy-sensitive; a friendship never grants record access |
| H12 | Hardening: one-command start, reset, runbook, backup of the demonstration database, flaky tests, tracker sync, final full verification (old H6) | 21 | Always last |

Deferred and unchanged: M17.4 environmental signals, M19 ML (needs real data), M16.5 ABDM, M6 production items, M20 production validation.

## Decisions for the owner (recommended first)
1. Build H5 A to D now, as one continuous cycle, with the fake provider.
2. Accept the wave order H6 to H12 above, or reorder it. Recommended: H6, H7, H8, H9, H10, H11, H12.
3. H9 needs you to decide guardian rules (DD-003, DD-004) and vaccination and growth sources (DD-020, DD-021); recommended: demonstration-only choices recorded in the demonstration database, as in hackathon mode.
4. H11 is large; recommended: build it last before hardening, and drop it first if time runs short.
5. Same standing rules: no frontend, no development database, no commit or push without your approval, synthetic data only, DD-016, DD-055, DD-022b and DD-047 stay open.


## Built so far (2026-12-21, uncommitted)
- **Stage A** (`test/h5-demo-ai.e2e-spec.ts`, 3 tests, scratch database): the nine questions (AI-002) for the four demonstration women and the postpartum woman through the real route. Every answer carries its used-line and the care line, no diagnosis wording, and is either from her records with sources or says plainly nothing is recorded. Result: 38 of 45 answered from records; the others are the visit sheet (what to discuss with a gynaecologist, all five) and "nothing is recorded" for the pregnancy question for three women who are not pregnant. The stand-in model cites what it is given, so this proves retrieval, consent, citation and guards, not model wording.
- **Live mode** `npm run ai:eval:demo`: the same questions to the real model once the owner has set the provider and key in `.env.e2e`; refuses with a clear message until then; writes `FEMME_AI_EVAL_REPORT` when set.
- **Demonstration fix:** the demonstration women now grant `AI_CATEGORY_ACCESS` and let FEMME AI use every available kind through `PATCH /ai/settings`, so FEMME AI can read their sleep, activity, food, drink and mood records (off by default, as designed). Before this, FEMME AI never saw the lifestyle records of the four women.
- Safeguard removals: three, two caught; the third (the contributor's own consent check) survived because a later filter also stops it. Defence in depth, not a gap.

## Finding: what FEMME AI can and cannot see (lifestyle, H3, H4)
Wired: sleep, activity, food, drinks, mood and energy check-ins and her habits (category LIFESTYLE, off until she allows it); pregnancy dating, milestones and body changes; cycles; conditions; medicines; labs; documents; proactive items.
Not wired: feeding logs, contractions, baby movement, plan items (H3); appointments, visit notes and the visit brief, goal progress, activity consistency and lifestyle observations (H4); wellness content as reviewed education (AI looks up only `glossary-` and `education-` keys, not `wellness-`). These need category decisions (which consent covers feeding or a visit note) and are proposed as **stage E** below.


## Stage E3 and E4 built (2026-12-21, owner: "Approve E3 and E4 and complete it in one continuous cycle"; E1 and E2 are not approved and not built)
| Piece | What exists |
|---|---|
| E3 facts | New contributor `journey-lifestyle-summary` (`ai-platform-contributors.ts`) and pure builders `ai-lifestyle-summary-facts.ts`: **activity consistency** (days active in the last 30 days, the 30 before, week by week, her own minutes), **recording days** per log (sleep, activity, drinks, meals, check-ins) beside the period before, and **goal progress** (records added in 30 days for each goal that counts a kind of record). Each fact points at the records counted (up to 60), so an answer can cite them. The lifestyle-summary services return those records through new `activityConsistencyWithRefs` and `observationsWithRefs` (the routes are unchanged) |
| E3 consent | Activity and recording-day facts need LIFESTYLE. A goal fact needs PROFILE **and** the kind of record it counts (cycles: REPRODUCTIVE, symptoms: CONDITIONS, documents: LABS_AND_DOCUMENTS, medicine doses: MEDICATIONS, sleep and activity: LIFESTYLE) and carries that category. A goal about visits is not counted (visits stay outside FEMME AI); her own goal and the goal to plan a pregnancy have no count |
| E3 routing | Goal questions ("goal", "on track", "my progress") now also reach the kinds goals count; "active", "fitness" and "consistent" reach LIFESTYLE (`ai-question.ts`) |
| E4 | `ai-wellness-topics.ts`: a fixed table of question topics (breathing, meditation, relaxation, sleep, low mood, worry, stress, journal, cycle-phase eating and movement, PCOS, pregnancy, postpartum, hot flushes, hydration, routine, getting help now) to `wellness-*` item keys; **the first matching topic decides**, at most 3 keys. The education lookup tries them first (`AiEducationService.candidates(context, language, question)`); FEMME prints the library's own text, the model only names a candidate by id; the question is read in memory and never stored. Pregnancy, after-birth and change-of-life items appear only when the question says so, and a phase item only when it names the phase. Every one of the 42 items can be reached (a test checks) |
| Fixes in passing | "entrys" in FEMME AI's existing wellness facts is now "entries"; the demonstration women now have goals (set through the real route) so goal progress has something true to count |
| Registrations | `PLATFORM_DOMAINS`, orchestrator module, `LifestyleSummaryModule` exports its service, the wellbeing table-name guard lists the new facts file, AI release-gate baseline re-accepted (five file hashes: education service, answer pipeline, question routing, journey facts, contributors; evaluation run first, 18 of 18) |

Proof: unit `ai-lifestyle-summary-facts.spec.ts` (9), `ai-wellness-topics.spec.ts` (19); e2e `h5-demo-ai` 9 of 9 (nine questions, lifestyle on and off, E3 activity, recording days, goals, consent, another woman; E4 reviewed text for breathing, sleep and worry, getting help, pregnancy item only for a pregnancy question). Safeguard removals: 14, 13 caught immediately; one survived (the contributor's own LIFESTYLE check) because the assembler also drops a fact whose kind is not in use, which is overlapping protection. One removal needed its target made unique (a duplicate topic line, now removed) and was then caught.

Not done, by design: E1 (feeding, contractions, movement, plan items) and E2 (visits and notes) stay outside FEMME AI until the owner approves them; wellness content is English only; a sentence such as "I feel anxious" is still treated as logging a stress check-in (the conversational logging has priority), and the wellness items answer a question about worry, not a statement of a feeling.


## Stage C built, and a defect found by the full run (2026-12-21)
**Stage C, logging by chat for the demonstration women.** `h5-demo-ai` now takes each of the five demonstration women through the eleven kinds a woman logs by chat (a symptom, sleep, a drink, a weight, a mood check-in, a bleeding day, a meal, an activity, a body temperature, an ovulation test, a journal entry) and a blood pressure. For each: her words become a draft, **nothing is saved** (the table's count is unchanged), a part she did not say is asked for and she answers in the same draft, and only her confirmation saves a record that is hers, entered by text and unverified. Also tested: another woman's draft is missing to anyone else and her confirmed entry shows on her own timeline only; a discarded draft saves nothing; a second confirm saves nothing more. Four removals were each caught (finding a draft for any woman, saving as a form entry, ignoring the revision she saw, saving an incomplete draft).

Found while writing it: a statement without a day ("I drank 500 ml of water today") right after a confirmed entry can be read as a **correction** of that entry (existing, accepted behaviour; the draft says what it corrects and nothing is saved until she confirms). I did not change it; the tests use the plain statement in a new conversation.

**Defect in my own E3 work, found by the full run with the intelligence service reachable.** With findings present, the goal-progress facts were cut from the request (the request holds at most 60 facts and 6,000 characters, ordered by rank, then date): they were ranked after the long findings. They are now ranked with what describes her (rank 0, no date), a unit test pins it, and it was removed once and caught. The test that exposed it passed without the service and failed with it, so the demonstration tests need the service running.

**Stages B and D** need no new code: the visit sheet (appointment preparation) and the laboratory explanation already exist and are covered by the accepted logging, golden-question and document suites; `npm run ai:eval:demo` and `ai:eval:live` are ready for the key.


## Stage E1 and hydration (built 2026-12-23, owner: "Yes, build both"; uncommitted)
| Piece | What exists |
|---|---|
| E1 FEMME AI and pregnancy tools | New AI category `PREGNANCY_TRACKING` ("Pregnancy tools and feeding"), **off until she turns it on**, permission scope PREGNANCY, migration `20261223100000_ai_pregnancy_tracking` (adds an enum value). Contributor `journey-pregnancy-tracking`: movement counts, timed contractions (and that the approved limit was reached), checklist and birth plan progress, the feeding log. Counts, times and standard checklist lines only: never her notes or her own list lines, never a judgement. Appointments and visit notes (E2) stay outside FEMME AI |
| Hydration in cross-condition | Drinks readable only under `LIFESTYLE_INSIGHTS`; read as a **daily total** in millilitres (a day with an unconvertible amount is left out, an unrecorded day is unknown). Draft relationship `headache-low-fluid-intake` (under 1000 mL, same day) in `H5-DRAFT-RELATIONSHIPS.json`: **no source, weak, the number not set by a clinician**; approved only in the demonstration database (25 relationships). Asha has water records, drawn with a separate seed |
| Consent wording | The LIFESTYLE_INSIGHTS description now names drinks. A grant made under the old wording now also covers drinks: acceptable only because no real user exists |

Proof: unit 3,606 passed, 1 failed (the AI release gate, awaiting the owner's acceptance of the new baseline), 1 skipped; e2e `test/ai-*` and `test/cross-condition*` 341 passed and the retrieval evaluation 26 of 26 after adding a golden question; `h5-demo-ai`, `demo-women`, `demo-foundation` 43 of 43 (the engine wrote the hydration finding for Asha); `tsc` clean; OpenAPI regenerated and checked; no new lint warnings. Safeguard removals: 4 caught; removing the contributor's own category check was not caught, because the assembler also drops a fact whose kind is not in use. One `ai` feedback test failed once and passed on two re-runs. Full e2e suite not run. The migration was applied to `femme_test` only.

## Built 2026-12-23 (owner requests; uncommitted; no milestone or ADR status changed)

| Item | What exists | Limits |
|---|---|---|
| First cycle estimate | `GET health/cycle-predictions/first-estimate`: latest period start plus the length **she** stated (new `ReproductiveHistory.usualCycleLengthDays`), 4 days either side; demonstration only | New rule, not clinically reviewed; no fertile window |
| Follow-up: missing piece | Proactive kind `MORE_NEEDED`: asks only for sleep, water, activity, mood or periods, never symptoms | One at a time |
| Follow-up: heads-up | Kind `PATTERN_HEADS_UP`: a passed recurrence before a period plus a current next-period estimate | Said as "often", never "will" |
| Cross-condition | Draft rules `headache-against-her-usual` (baseline) and `headache-period-with-sleep-and-water` (several factors); 27 approved in the demo | No published source; numbers not set by a clinician |
| Today view | `GET health/today` (`modules/today/`): pointed out, visits, pregnancy, cycle, documents to review, ordered by her layout; no cycle while pregnant, after a loss, postpartum or menopause | No medicine-due card |
| M17.1 signals | `health/behaviour/*`: consent `BEHAVIOURAL_SIGNALS` (now CURRENT) plus a switch per signal; daily totals only; iPhone limits; export, erasure; migration with rollback | Backend only: no phone app sends real data. DD-035, DD-036 stay OPEN (built as daily aggregates, iOS excluded: proposed, not decided) |
| M17.2 baseline | Last 7 days against the 28 before; past her spread, a quarter of usual and a floor | Thresholds are constants, not yet in the rule registry (BEH-042) |
| Across the platform | Proactive `ROUTINE_CHANGE`; FEMME AI category "Behaviour and device patterns" (off by default); shown in Today through proactive | **Not** in the cross-condition engine (BEH-043): needs a readable domain with its own consent path and an approved relationship |

Open defect found, not changed: `POST health/profile/me/contraception` without `startedOn` answers 500 (the column requires a precision).

### "Your Year with FEMME" (owner approved 2026-12-23; uncommitted)

`GET health/wrap?year=` (`modules/wrap/`): cards (showing up, what eased, what's new, rhythm, what you found, next year), a garden of six plants staged by months done, and a `share` block with no health detail. Owner only, nothing stored, no model, pregnancy records not read. Thresholds (30 logged days, 60% to count as eased) and card wording are drafts. Backend only: garden artwork and screens come from Claude Design. Asha's history has no visits or reports (no tree). Her acne is planted as less frequent from July (demo data only, owner approved), so "what eased" shows.

### Found by walking the demo as a new user (2026-12-23, owner asked for it to work like a normal app)

- Cross-condition links were never calculated in the running app (only tests called it). Now: `POST health/findings/refresh` (she asks), the daily proactive pass, and the demo loader.
- The demo settings lacked email settings (no verification email) and kept the normal sign-up limit (a second reset within an hour failed). Both set in `.env.demo.example`; the raised limits are demonstration only.
- The demonstration women had chosen no journey, so their Today views were empty; the loader now chooses through the real onboarding routes.

### Steps (owner approved 2026-12-23)

Phone signal `STEPS` (consent plus its own switch), `GET/POST health/behaviour/steps[/add]`, a "steps" card in Today, "always add" for finished days, `ActivityEntry.steps` (also typed by her and logged by chat, with her note). No step target. The phone app that counts is not built; no real model tried. New AI and chat-logging evaluation baselines accepted by the owner after both passed.
