# M13.5 Conversational text logging: acceptance record

**Decided by the owner on 2026-12-19:** "Accept and fix race", in reply to "Do you accept M13.5 as described in the acceptance request, applying the proposed requirement statuses and moving ADR-103 to Accepted, and should I fix the same-instant race in the M13.4 conversation code?". The work was uncommitted at the decision; nothing was pushed, merged or deployed; the development database was not touched. No key was used and no real model was contacted.

[Acceptance request](M13.5-ACCEPTANCE-REQUEST.md), frozen plan SHA-256 `f9828ec05e3b7e9c4ff93c7393246195d06640f43693984425ba34f5504b1052` (unchanged), [amendment A1](M13.5-PLAN-AMENDMENT-A1.md) SHA-256 `b6b2c3429e0497e6eed629132336d130ef138fb5418172ebeb2fa77fc9c88734`. Code-tree fingerprint of the verified run `231892c89a5214b1eaf7f497e09cc01922c8cd9d57a57423ac5f922a689caa22` (unit 2857, end-to-end 2752 with 1 skipped, Python 1487); the race fix below came after it and was verified by a second clean full run, fingerprint `0abd5afae8f4646ccc87486037caaaf82e26f292298ae607e9bf276a15a0afd4` (unit 2857, end-to-end 2754 with 1 skipped, Python 1487, lint 11, all other checks clean; 08:02 to 08:20 UTC).

## Decided
| Item | Now |
|---|---|
| M13.5 | **Accepted as built**: conversational text logging, sixteen kinds of draft, synthetic data, stand-in model, no screens. Tracker **Tested** with this note |
| ADR-103 | **Accepted** |
| AI-042, AI-043, HDF-012, INP-110, INP-070 | **AC within scope** |
| AI-041, AI-007, INP-003, MED-023 | **TS** |
| The same-instant race in M13.4's conversation code | **Fixed with the owner's approval** (below) |

## The race fix
"One question at a time" was decided before the message was added, in two steps that were not one locked step, so two messages sent at exactly the same instant could both be accepted. It is now decided **inside the conversation's row lock where the message is added** (`AiConversationsService.append`, for a woman's question): if her newest message is a question still waiting for its answer (within 120 seconds), the second is refused with the same 409 `ANSWER_IN_PROGRESS` as before. Nothing else changed; the earlier check stays as the quick path. Tests: two simultaneous questions in one conversation, five rounds for logging and four for questions, exactly one accepted each time; removing the in-lock check makes both fail.

## Stays open
No real model tested (the live evaluation needs the owner's key); the rules alone read 5 of 30 unseen phrasings, so natural language depends on a model; the word table and time resolver are engineering drafts, English only; no condition, laboratory result, new medicine, pregnancy-specific record, condition-module detail or deletion by conversation (amendment A1); AI consent policies are placeholders, so no woman can use any of it yet; work since commit `1210c16` is uncommitted and not in a backup. DD-016, DD-055, DD-022b and DD-047 stay OPEN.
