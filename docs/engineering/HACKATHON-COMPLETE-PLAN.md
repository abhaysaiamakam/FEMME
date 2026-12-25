# Hackathon: a complete, working FEMME (audit and plan for the owner, 2026-12-20)

**Status: a proposal for your decisions. Nothing here is built, approved or re-statused.** It replaces the shorter [HACKATHON-PLAN](HACKATHON-PLAN.md) draft once you approve it. Scope rule you gave: everything that makes the product work end to end is in; clinical connection beyond the downloadable doctor-ready PDF is **deferred, not discarded**; after the hackathon we return to the normal workflow (production polish and the remaining waves).

## 1. Audit: what is really incomplete
Read from the tracker, the plans and the code (not from memory). 117 milestones: about 70 are built and tested; **the rest fall into five groups**.

### A. Blockers to a working demonstration (these decide everything)
| # | Blocker | Why it matters | Fix |
|---|---|---|---|
| B1 | **No approved relationship exists.** The cross-condition engine, its methods (counts, both-halves check, logging check) and ten drafted relationships are built (M11.5 stages A to D), but a relationship is invisible until two reviewers approve it and its source is assessed. Today FEMME AI says "no approved relationship was available" | The engine works and **shows nothing**; this is the gap between the vision and a demonstration | Separate demonstration database, made-up reviewer identities, load and approve (your 2026-12-18 and hackathon-mode decisions allow exactly this) |
| B2 | **No demonstration database and no believable data.** A loader for one woman exists; nothing holds 12 to 18 months of records with real links in them | Every intelligent feature needs a history to be intelligent about | Demonstration database plus loaders that write through the real services, so provenance is real |
| B3 | **Lifestyle is closed to cross-condition intelligence (M11.7).** Sleep hours, stress, food, hydration and activity are not read by the engine | The best-known links (migraine and sleep, PCOS and lifestyle) are the ones a judge asks for | Build M11.7 (you approved it in principle) |
| B4 | **FEMME AI has never been judged by a real model.** The machine is complete; no answer has been scored on real model output | The demonstration is mostly FEMME AI | You paste the model key into `backend/.env`; I run the evaluation within the spending cap |
| B5 | **Screens.** Backend only so far (M4, M5.4, M15 are screens/mobile) | A hackathon is seen on screens | Decision D2 below: yours, or a thin demo console from me |
| B6 | Housekeeping that can embarrass a live demo: two tests fail intermittently (`ai-language`, `ai-assistant-golden`), unexplained; the tracker still shows M9.3, M14.4 and M11.5 as Planned | A flake on stage; confusing status | Find the cause of both flakes; sync the tracker after you accept |

### B. Product capabilities that are missing (from your product specification)
| Area | Missing | Milestone |
|---|---|---|
| Pregnancy tools | baby movement counter, contraction timer, hospital bag, birth plan, antenatal appointments, maternal measurements | M12.3 |
| Pregnancy education and safety | week-by-week content, urgent-symptom guidance, scan history | M12.4 |
| Postpartum and motherhood | recovery, feeding logs, postpartum wellbeing | M12.5 |
| Baby records | dependents, guardian permissions, vaccination and growth | M12.6 (vaccination and growth sources are open decisions DD-020, DD-021; DD-003, DD-004 on guardians) |
| Wellness | nutrition, hydration, fitness, sleep, mood journal, relaxation, meditation | M17.3 (partly M10.1 records already) |
| FEMME AI | conversational logging in every domain, voice companion | M13.10 (partly built), M13.8 |
| Proactive | periodic summaries, goal progress (the two kinds without providers) | rest of M14.4 |
| Appointments | create, remind and prepare for a visit | M9.6 |
| Governance | condition and life-stage content packs approved | M3.5 |
| Safety | clinical-escalation separation | M8.4 |
| Relationship set | CXI-062 (cycle and recurring skin observations) waits on a decision, DD-027 | M11.5 |

### C. Built but only as a machine (works, shows little until B1 and B2 are done)
The eight condition modules (migraine, PCOS, thyroid, endometriosis, adenomyosis, PMDD, perimenopause) are **all built and tested**, each with logging, summaries and FEMME AI journey data. What they lack for a demonstration is data, approved relationships linking them, and education content approved in the demonstration database. Symptoms, cycles, predictions, fertility, documents and laboratory intelligence, the timeline, personalisation, proactive engine, reports and FEMME AI are built.

### D. Deferred by your instruction (kept in the plan, not built now)
Sharing with clinicians and six-digit codes (M9.1, M9.2), specialist directory and nearby discovery (M9.4, M9.5), mobile apps (M15), real integrations (HealthKit and others M16; ABDM M16.5 is Blocked on external approval), behaviour signals (M17.1, M17.2), environmental signals (M17.4), community and messaging (M18), ML (M19), production work (M6, M20), dependents beyond what pregnancy needs. The doctor-ready PDF stays and is downloadable from the app.

### E. Still open and not blocking a demonstration
Legal and clinical sign-offs (DD-047, R-33, R-08, DD-016, DD-055, DD-022b), real-user validation, production security, backup and disaster recovery. They matter before any real woman uses FEMME, not for the demonstration.

## 2. The plan (order matters; each wave is built, verified and shown to you before the next)
| Wave | Content | Size | Why this order |
|---|---|---|---|
| **H0** | Demonstration database and one-command reset; loader that approves every draft rule, relationship, pack, language pack and education page under made-up, named reviewers; a switch that refuses to start with it in production; "demonstration, not clinically reviewed" shown on every relevant answer | M | Unblocks everything |
| **H1** | **Cross-condition engine fully working**: M11.7 lifestyle domains; the ten drafts approved plus new ones for sleep, stress, hydration, activity, thyroid against energy and mood, PMDD mood, endometriosis and adenomyosis pain against the cycle; DD-027 decided; insights with evidence, "checked, nothing clear" and "not enough records yet" cases; reminders to log (optional) | L | The headline capability |
| **H2** | **Four demonstration women** with 12 to 18 months of believable records written through the real services (PCOS with migraine and thyroid; trying to conceive; pregnant; perimenopause with endometriosis history), with real links hidden in the data and one deliberately thin record to show "not enough" | L | Everything else is shown on them |
| **H3** | **Pregnancy and motherhood**: M12.3, M12.4 (content approved in the demonstration database), M12.5; M12.6 only as far as mother and baby timeline needs (decision D4) | L | Product vision sections 6 and 7 |
| **H4** | **Wellness and lifestyle**: M17.3 (nutrition, hydration, fitness, sleep, mood journal, breathing and meditation), appointments M9.6, periodic summaries and goal progress for the proactive engine, M3.5 packs, M8.4 | M to L | Section 17 and a complete daily-use story |
| **H5** | **FEMME AI at full strength**: M13.10 (log by chat in every domain), voice (M13.8) if the key and your device allow, the nine specification questions answered live from the demonstration women, real-model evaluation, appointment preparation, report explanation | M | Needs your key; judged for real |
| **H6** | **Demonstration hardening**: one command to start everything (database, queue, intelligence service, backend), reset between runs, runbook and a script for the stage, API explorer for your screens, causes of the two flaky tests, tracker sync, backup of the demonstration database, final full verification | M | A demonstration that cannot fail |

Not built in any wave: new screens (see D2), anything in section D above.

## 3. What you will be able to show
A woman opens FEMME and sees her story on one timeline; asks FEMME AI the nine questions from the specification and gets grounded, honest answers; sees "your migraines fell around your period in 4 of your last 5 cycles, and on 3 of those nights sleep was disturbed" with its evidence, limits and "this is not a cause"; sees PCOS, thyroid, endometriosis and perimenopause experiences each filled with her data; logs by talking; is guided through pregnancy and postpartum; sees what FEMME noticed today and why; downloads a professional doctor-ready PDF.

## 4. Decisions I need (recommended first)
1. **Approve the scope above**, including that section D is deferred. 
2. **Screens**: do you build them against the API, or should I build a thin demonstration web console (against your standing "no frontend" rule, so only with your explicit yes)?
3. **Order**: H0 first, then H1 and H2 together, then H3 to H6. (Instead of "the three milestones": H0 contains the demonstration database; M11.7 is in H1; M9.6 is in H4; M17.4 stays deferred.)
4. **Baby records (M12.6)**: only the mother-and-baby timeline now, full guardian and vaccination later (recommended), or full now?
5. **DD-027 (skin relationship)**: include it as a draft approved in the demonstration only, or drop?
6. **The date** of the hackathon, which sets how much of H4 and H5 fits.
7. **Key**: paste the model key into `backend/.env` when H5 starts (I never write it); keep the 3-dollar cap or raise it.
