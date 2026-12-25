# Hackathon plan (draft for the owner's decisions, 2026-12-20)

Goal: a national-level hackathon demonstration that astonishes: **FEMME AI that knows her whole story and explains it, cross-condition intelligence that finds real links in her own records, and a professional doctor-ready report she can download.** Backend only (the owner builds screens). Records: [decision](OWNER-DECISION-HACKATHON-MODE.md).

## What the audit found (read-only)
- 55 tracker rows are still Planned; most are screens (M4, M5.4), mobile (M15), integrations (M16), community (M18), production work (M6, M20). Only a handful decide whether a demonstration is astonishing.
- **Cross-condition intelligence exists (the data layer, the findings store, the relationship hook in FEMME AI) but has no approved relationships**, so FEMME AI today says "no approved relationship was available". That is the biggest gap between what we built and what a judge would see. **M11.5 (approved relationship set v1)** is the missing piece.
- There is **no PDF or report generation at all** (no library installed). M9.3 is a fresh build.
- FEMME AI (M13.4 to M13.10, S1, S1b, S1c) is complete as a machine, but **no answer has been judged by a real model yet** (needs the owner's key), and the answers are only as good as the records behind them: **a demonstration needs a rich, believable made-up woman** whose records the AI and the report draw on.

## Stages (recommended order)
| Stage | What | Why it astonishes |
|---|---|---|
| H0 | **Demo foundation**: a separate `femme_demo` database; one command that loads it; made-up reviewer identities approve every draft rule, pack, relationship, language pack and education page; a switch that refuses to start in production; "demonstration, not clinically reviewed" carried in responses | removes every blocker in one place, safely |
| H1 | **Her demonstration story**: three made-up women with 12 to 18 months of believable records (PCOS with migraine and thyroid; trying to conceive; pregnant), including sleep, mood, labs, medicines, documents and cycle history, shaped so real links exist in the data | gives FEMME AI and the report something real to say |
| H2 | **M11.5 relationship set v1 and the insights surface**: migraine against cycle phase, migraine against sleep, PCOS cycle length against weight and sleep, thyroid TSH against energy and mood, PMDD mood against luteal phase, endometriosis pain against cycle; each with evidence, dates, method, limits and "not a cause" wording; one "her insights" API; FEMME AI cites them | the differentiator, working on screen |
| H3 | **M9.3 doctor-ready report and PDF**: a professional template (cover and summary, cycle chart, condition sections, laboratory trend charts, medicines, insights with evidence, timeline highlights, provenance and a demonstration footer), she previews and approves what goes in, then downloads; English first, Indian-script text where the data has it | the "download a report" moment |
| H4 | **FEMME AI at its strongest**: the nine sample questions from the product spec answered live from the demonstration women, appointment preparation, lab explanation, "what changed in three months", report explanation; real-model evaluation within the spending cap; a golden question set that must stay good | the "astonish" moment; needs the owner's key |
| H5 (optional, ranked) | adaptive "what matters today" feed (a small M14 slice), pregnancy mode shown for the third woman (M12.3 to M12.5 slice), simulated HealthKit import (M16.2 slice), a care-team share by six-digit code (M9.1 and M9.2 slice) | breadth on the day |

Not in scope unless the owner says so: screens, mobile, community and messaging (M18), production work (M6, M20), real integrations that need partner approval (ABDM, M16.5).

## Decisions I need (recommended answer first)
1. **Order and scope**: H0, H1, H2, H3, H4 in that order, H5 only if time allows? 
2. **Report language**: English report, with Telugu, Hindi and Kannada text kept as written where the record has it (the PDF needs an Indic font, which I would add from the free Noto family)?
3. **PDF library**: add `pdfkit` (a mature, widely used PDF library, no browser needed) as a new dependency?
4. **Date**: when is the hackathon? It sets how much of H5 is realistic.
5. **Keys**: you paste the Haiku key into `backend/.env` when H4 starts (I never write it); the spending cap stays at 3 dollars unless you raise it.
