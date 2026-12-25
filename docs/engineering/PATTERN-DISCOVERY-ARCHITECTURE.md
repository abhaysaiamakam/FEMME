# Pattern Discovery and Intelligence: architecture and roadmap

**Status: DRAFT for the owner's review, 2026-12-14. Design only: nothing is built, and no requirement, ADR, milestone, status or accepted plan is changed.** The milestone numbers below are proposals. The first stage has its own plan: [M11.6-PLAN](M11.6-PLAN.md).

## Verdict first
1. **Build personal discovery, small and strict.** A search over an approved list of pairs in one woman's records.
2. **Do not build population research now.** There is no data, no ethics approval, no research consent flow and no reviewer. Design its boundary; build nothing.
3. **Do not build a new pillar, store, registry or evidence system.** Most of the ten components exist.
4. **ML comes last and must earn its place.** On one woman's diary there is rarely enough data for it.
5. **Expect silence at first.** A strict search usually finds nothing in a woman's first year. That is the price of not inventing patterns.

## What a synthetic test showed
[Script](PATTERN-DISCOVERY-SIMULATION.py). Twelve symptoms, "does B follow A the same or next day", invented diaries. It shows how the arithmetic behaves, **not** anything about women or medicine.

| Question | Loose testing | Strict (corrected across pairs, both halves) |
|---|---|---|
| Nothing real, all 132 pairs, 12 months: women shown a false pattern | 94% | 1% |
| Same, searched again every month to 24 months | 100% | 6% |
| A real link (half the time), 132 pairs, found at 6 / 12 / 24 months | 74 / 96 / 100% | 13 / 53 / 97% |
| The same link, a list of 20 pairs | 74 / 96 / 100% | 30 / 77 / 100% |
| A weaker link (3 in 10), list of 20 | 42 / 73 / 95% | 8 / 31 / 71% |

What follows from it:
- Loose search invents patterns for almost everyone. It must never be shown.
- A short approved list finds real links much sooner than "try everything".
- **Searching again as data arrives raises the false rate** (1% to 6% here). The design must budget for repeated looks.
- The "both halves" check added little here, because the test had no habits that drift. Keep it, but do not rely on it.
- The test had no menstrual cause shared by two symptoms. Real diaries do, and that would produce true but misleading pairs.

## 1. Proposed architecture
```
her permitted records ─ M11.1 data layer (permissions, trust, duplicates, time)
                              │
        ┌─────────────────────┼──────────────────────┐
   named relationships     her baseline           discovery search  (new)
   (M11.2, M11.5)        and changes (M11.3)      approved list only
        └─────────────────────┼──────────────────────┘
                     guards: logging, both halves, correction, cycle
                              │
              findings and evidence (M7.1, M11.4) ─ deletion, staleness
                              │
                  her view  →  later: AI explains (M13), PAHE orders (M14)
```

| # | Component | Already there | New | Method | My view |
|---|---|---|---|---|---|
| 1 | Temporal patterns | cycle phase, windows, k-of-n, trends (M11.2, M11.3, M11.5) | sequences "B after A" | deterministic, statistical | Build sequences only. No open-ended weekly or yearly seasonality yet |
| 2 | Multidimensional discovery | named relationships only | search over approved pairs | statistical | Pairs only. Three or more variables: too many combinations for one person |
| 3 | Personal anomaly | baseline and rule (M11.3), comparisons (M11.4) | nearly nothing | statistical | Do not rebuild. Add a check that logging did not change |
| 4 | Change points and trends | trends, before and after (M11.3, M11.5) | change-point detection | statistical | Defer: often it detects a change in logging |
| 5 | Hypothesis evaluation | exact tests, Holm (M11.3) | budget for repeated looks, cycle check | statistical | Required before anything is shown |
| 6 | ML | none | | ML | Defer to M19; must beat the statistics on the same test |
| 7 | Candidate relationships | registry, two people (M3.3) | candidate queue | governance | Only from research or a clinician's idea, **never from a woman's private results** |
| 8 | Evidence and reproducibility | pins, hashes, versions (M7.1, M11.4) | record what was tried, including what failed | deterministic | Reuse |
| 9 | Clinical governance | M3.3, M3.4 | approval of the method and pair list | process | Reuse |
| 10 | Monitoring | staleness, withdrawal by rule retirement | false-discovery checks on synthetic data each release | statistical | No pooled statistics from real users without their consent |

LLMs take no part in finding, testing or approving anything. Later they may only put an existing finding into words.

## 2. Two modes, kept apart
| | A. Personal | B. Population research |
|---|---|---|
| Data | one woman, her own | many people, authorised research datasets |
| Consent | her own opt-in | `RESEARCH` consent (exists, "not yet built") plus a specific approved study |
| Runs in | the application, on request or schedule | **a separate system**: separate database, keys, access and people. No read path from the application database |
| Output | counts to her only | a hypothesis for clinical review, never shown to a woman |
| Staff see | nothing of her results | study results, not individuals |
| Approval | method and pair list, once | ethics committee, data-use agreement, legal basis, per study |
| Validation | synthetic for code; clinical review for meaning | held-out and external data; representativeness and subgroups |
| Feeds the other? | No | Only through the registry: a reviewed relationship |

**Never:** a woman's private discoveries becoming registry candidates, staff reports or training data without her separate authorisation. Even a count of "how many women had pair X" is population research.

## 3. Roadmap placement
Not a new pillar and not a new wave. It is more of P11, the cross-condition engine.

| Proposed | Content | Wave | Gate to start |
|---|---|---|---|
| **M11.6 Personal discovery** | [plan](M11.6-PLAN.md): search, guards, findings, consent | W6, after M11.5 stage C | your approval |
| **M11.7 Discovery quality** | repeated-look budget review, release checks, candidate queue for clinicians' own ideas, change points if justified | W6 | M11.6 in use |
| **M19.1 / M19.2** (exist) | model registry, data readiness, validated ML, including any discovery model | W10 | unchanged |
| **M19.3 Population research** | separate environment and governance | W10 or later | ethics, legal, data, reviewer. **Do not schedule yet** |

## 4. Dependencies
| Needs | State |
|---|---|
| M11.1 data layer, M11.2, M11.3 | Accepted |
| M11.4 evidence and deletion | Partially accepted; TD-129 open |
| M11.5 logging guard, both halves, marked episodes | Built (stages A to D); no relationship approved |
| M3.3 registry | Accepted |
| Clinical reviewer (DD-047) and M3.5 packs | **Missing: blocks activation, not building** |
| New consent wording | The current purpose says "approved relationships", so it does not cover searching |
| M6.4 legal review | Planned: needed before activation |
| FEMME AI (M13), PAHE (M14) | Not needed. They consume findings later |

## 5. Relationship to M11.5
M11.5 asks **named questions** backed by a source. M11.6 asks **"is anything on this approved list happening to you?"** and has no medical evidence behind a particular hit, only arithmetic. They share the data layer, guards, findings and registry. A hit that a clinician finds meaningful can be researched and written as an M11.5 relationship by a person.

This changes two decisions you approved: M11.3 D4 ("nothing is tried until something works") and M11.5 G10 ("nothing is searched for"). M11.6 replaces them **for the approved list only**, with correction for everything tried.

## 6. Relationship to W10 validated ML
M11.6 is not ML: it counts and tests. ML belongs to M19 and only where it beats the statistical baseline, with suitable data, calibration and subgroup results. It is not needed for M11.6 and M11.6 does not depend on M19. The synthetic test harness built for M11.6 is what a later model would be measured against, **in addition to** real validation data.

## 7. Data, privacy, clinical and legal
- **Closed data.** ADR-050 and M10.1 forbid making findings from sleep, activity, food, water, mood, stress and journal records. So "nutritional" and most "lifestyle" discovery is **not possible today**. Opening any needs a new decision, consent purpose, reader and tests. I do not recommend it in the first version.
- **Data minimisation:** codes and dates only; no notes; numbers only to the Python service (M11.3 D2).
- **Clinical:** a reviewer approves the pair list, the numbers, the wording, and which pairs must never be shown (for example a medicine and the symptom it is taken for).
- **Legal:** searching may move FEMME further towards medical-device rules than named patterns. Get advice before activation. DPDP review for any research.
- **Synthetic data** shows that code behaves as designed. It is never clinical or real-world validation.
- **Real data** is needed for every claim about people. [None of the public datasets reviewed](DATA-SOURCES-REVIEW.md) can simply be used.

## 8. Risks and open decisions
| Risk | Handling |
|---|---|
| Coincidence shown as a pattern | short list, correction, repeated-look budget, minimums |
| Two symptoms both follow the period and look linked | cycle check; say "both around your period" instead |
| She logs more on bad days | count only logged days; logging minimum |
| Medicine looks like a cause (taken because of the symptom) | exclude such pairs |
| Alarm, or symptom watching | opt-in, calm wording, can be switched off; safety rules come first |
| Silence disappoints | say what is still needed (M11.5 G8) |
| Pressure to loosen thresholds to "find more" | numbers live in an approved rule and every change needs two people |

Open: DD-047 (reviewer), DD-028 (statistical standards), who decides the pair list, legal position, whether closed data is ever opened.

## 9. Recommended sequence
1. Approve M11.6 and build its stage A: the statistics and the synthetic test harness. Nothing user-facing.
2. Stages B to D, all switched off.
3. In parallel, you find a clinical reviewer and get legal advice. Without both, nothing reaches a woman.
4. Activate for a small, consenting group after review.
5. Only then consider M11.7, and much later M19 and research.

## Should not be built
- An LLM that proposes or approves relationships.
- "Try every combination" across all records.
- Clustering or deep learning on one woman's diary.
- Automatic registry drafts from real users' results.
- A second findings store, evidence system or registry.
- Disease prediction, or "anomaly" wording that suggests illness.
- A population research system before there is a study, approval and data.
