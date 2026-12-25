# M1.6 Adaptive onboarding: acceptance record

**Decided by the owner on 2026-12-07.** No commit, push, merge or deployment was made for this decision; the development database was not touched.

Plan: [M1.6-PLAN](M1.6-PLAN.md). Results: [M1.6-RESULTS](M1.6-RESULTS.md). Design: [ADR-056](DECISIONS.md).

## 1. Owner decision
"accept m3.3 and also m1.6, before we close m1.6 is there anything left, if yes what, and are they satisfied in upcoming milestones anywhere? if yes accept it and close w0"

## 2. What was left, and where it goes
| Left over | Where it is scheduled |
|---|---|
| IDN-097 fertility entry point (parent IDN-021) | M7.5 (W6) |
| IDN-098 PCOS, IDN-099 migraine, IDN-100 menopause entry points | M10.4, M10.3, M10.9 (W6) |
| IDN-093 prompts respect follow-up controls (parent IDN-022) | M8.3 (W3) |
| IDN-095 AI honours her permissions (parent IDN-023) | M13.2 (W8) |
| PAH-052 first dashboard, PAH-054 default experience screen (parents PAH-026, PAH-041) | M4.5, M4.2: **screen milestones, deferred with the frontend, in no wave** |
| TD-69 catalogue wording not clinically reviewed | M3.2 (W1) |
| R-27 lawful basis for core processing | **No milestone is named.** A legal and owner decision; M6.4 (compliance, W4) is where I would expect it |

Every product item has a milestone, so the owner's condition for accepting M1.6 is met. R-27 predates M1.6, concerns the whole platform and stays open.

## 3. Status changes
| Item | Before | Now |
|---|---|---|
| M1.6 | Tested | **Accepted** |
| ADR-056 | Proposed (acceptance with M1.6) | **Accepted** |
| IDN-020, IDN-092, IDN-094, IDN-096, PAH-051, PAH-053 | TS | **AC** |
| Parents IDN-021, 022, 023, PAH-026, PAH-041 and the later children | PL | PL (open) |

## 4. Wave W0 not closed
The plan puts a third item in W0: "the dependent-ownership model designed before M2.7, M9.1 and M13.2". **It has not been done**, and the only dependents milestone, M12.6 (W7), comes long after M2.7. The owner's condition for closing W0 is therefore not met for this item; it needs a decision.

## 5. Also noted
The tracker still shows M1.5, on which M1.6 depends, as "In progress", although it was accepted on 2026-12-05 ([record](OWNER-DECISION-M1.5.md)). The plan calls this a record correction that needs the owner's approval; not changed.
