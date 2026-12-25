# M13.6: acceptance record

**Decided by the owner on 2026-12-19:** "Accept and backup", in reply to "Do you accept M13.6 as built, including the three departures, and should I take a fresh backup ...?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched. No key was used and no real model was contacted.

[Stage record](M13.6-STAGES.md), [acceptance request](M13.6-ACCEPTANCE-REQUEST.md), [audit](M13.6-AUDIT.md), frozen [plan](M13.6-PLAN.md) (SHA-256 `59fce214648638d006fcd330f92b5e9535a4c8c62e6f1a5859e85073d1c8fccb`). Code-tree fingerprint of the verified run `3250097be831d36bdcc1a11a19d5747d8df9eaf58aa564441c6cd7257a990b49`.

## Decided
| Item | Now |
|---|---|
| M13.6 | **Accepted as built**: five routine tools (tracking reminder, pause all check-ins, one medicine's reminder, quiet hours, weight unit) that run only with the confirmation token the app issues; sensitive actions not offered and tested |
| The three departures | **Accepted**: no logging-reminder tool (it is tied to one finding); only creating a check-in and pausing all are tools; the display preference is the weight unit only |
| ADR-105 | **Accepted** |
| Threat rows | T56 Tested; T73 added |
| Wording | stays **draft** until clinicians review it (DD-047) |
| Backup | taken the same day (see the README log) |

## Stays open
The UI step that shows the token (a route and tests stand in); sharing and appointment milestones; the live evaluation (the owner's key); AI consent policies are placeholders; work since commit `1210c16` is uncommitted.
