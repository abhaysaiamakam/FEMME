# Acceptance request: S1c (speech in four languages) and S1b (real-time voice conversation)

2026-12-20. Both were built and verified in one cycle at the owner's instruction (M13.8 deferred by the owner). Records: [S1C-PLAN](S1C-PLAN.md), [S1B-PLAN](S1B-PLAN.md) (both frozen), [S1C-STAGES](S1C-STAGES.md), [S1B-STAGES](S1B-STAGES.md). ADR-108 and ADR-109 are **Proposed**. Neither is in the tracker or the build order; nothing is committed and no status has been changed.

## What the owner can now do (backend)
- Speak in English, Hindi, Telugu or Kannada, or mix them, **without choosing a language**: the engine finds it from the sound (right in all 120 measured cases) and the transcript has spoken numbers as digits, with the words as heard beside them.
- Hold a spoken conversation: a recording in, the transcript, and the checked answer back sentence by sentence as events; interrupt by closing the stream; speak again while the last answer is still being made.
- Everything stays inside the existing safeguards: consent first, the urgent check on what was heard, numbers, doses and dates shown to her before anything is asked, nothing saved until she confirms, and **no word of the model is shown or spoken before the whole answer has passed the checks**.

## What it is not
Word error is 0.05 (English), 0.16 to 0.20 (Hindi), 0.19 to 0.29 (Telugu), 0.07 to 0.16 (Kannada) **on machine-made voices**. Telugu with clean speech misses the 0.25 goal. Kannada mixed with English words was taken for Telugu 3 times in 4. Real voices will be worse. It does not shorten the time the assistant takes to think, and live partial transcripts are not built.

## Decisions for the owner
1. Accept S1c and S1b as Tested? (Accepted would need real recorded speech and native review of the number words.)
2. Approve ADR-108 and ADR-109 (Accepted), or change them?
3. Approve the two new chat-coverage exemptions: `POST /ai/conversations/:id/messages/stream` and `POST /ai/voice/conversations/:id/turns` (the assistant's own routes, writing nothing the ordinary routes do not).
4. A Python runtime next to the Node backend for the Indian-language models: accept for now, or ask for another route?
5. Add S1c and S1b as rows to the build order (they are not there), or leave them as engineering records?

## Open items (not part of the decision)
Real recordings from native speakers; native review of the number-word tables; mixed-language speech; packaging the model files (kept in `~/femme-models`, outside the project); live evaluation of answers needs the owner's Haiku key; M13.8 deferred.
