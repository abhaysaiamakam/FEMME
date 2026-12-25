# S1 acceptance request: voice backend

2026-12-20. Covers [S1-STAGES](S1-STAGES.md) under the frozen [plan](S1-PLAN.md) and [audit](S1-AUDIT.md). Backend only, synthetic data, test database only, no screens. Nothing committed; **no status changed**. **No key was used, no real model contacted, nothing downloaded.**

## Recommendation
**Accept S1 as built for what it is: a safe, tested voice path (recording to a transcript she checks), proven with a stand-in engine and machine-made speech.** I do not recommend calling it complete in the sense of "women can speak Telugu or Kannada to FEMME": that needs a speech engine installed and measured and real recorded speech reviewed, both open. Recommended status: **Tested** with those items open (as for M13.7), your call. S1 is not in the tracker table (it is row 64 of the build order), so the status would be recorded there.

## Acceptance
| Criterion | Result |
|---|---|
| D1 to D10 built as approved | Met, with the four departures in the stage record |
| Audio never kept, including on failure | Met (tested: temporary files counted before and after, on success, refusal and engine failure) |
| Voice cannot skip a text safeguard | Met: the transcript is returned unsaved; it becomes a message only through the existing route |
| Urgent statement spoken aloud | Met: the screen runs on what was heard and returns with the transcript (rule data is governed content, so a real match needs approved rules) |
| Consent and withdrawal | Met: own purpose, default off; refused without it or without text assistance consent |
| Hostile or odd files | Met for type, size, length, converter arguments and protocol limits |
| Accuracy per language | **Not measured**: no engine installed |
| Real-time streaming | **Not built**, by design (amendment A1) |

## Decision: accepted 2026-12-20 as Tested (owner: "accept as tested"); the four departures, ADR-107 (Accepted) and the two chat-coverage exemptions are approved; the owner also approved downloading whisper.cpp and a model
## Decisions asked
Accept S1 and the four departures, and approve the two chat-coverage exemptions for the voice routes; ADR-107 moves from Proposed to Accepted; the status you choose; whether to install whisper.cpp and a model (a download, I will ask first); and whether to plan S1b.
