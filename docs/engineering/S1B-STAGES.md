# S1b stage record: real-time voice conversation (2026-12-20)

Against the frozen [S1B-PLAN](S1B-PLAN.md) (SHA-256 `98165f1836ff1ba31118fb678ac4098f902f793997c0bb5002c8f6bcf4d58dce`). Backend only. Nothing committed.

## What was built
| Piece | Where |
|---|---|
| Sentence splitter (the pieces joined equal the answer exactly; no cut inside numbers, abbreviations or list numbers; very long sentences cut at a comma) | `ai-assistant/sentences.ts` |
| The event stream: `working` heartbeat, `sentence`, `done`, `error`; never cached; notices when she cuts in | `ai-assistant/answer-stream.ts` (`SseSession`, `AnswerStreamService`) |
| Typed or confirmed text, streamed | `POST /ai/conversations/:id/messages/stream` |
| A spoken turn: recording and client message id in one request; `transcript`, then `repeat`, `confirm` or the answer | `POST /ai/voice/conversations/:id/turns`, `voice/voice-turn.service.ts` |
| Waiting for the last answer (25 s) instead of a conflict; not waiting for someone who has gone | `voice-turn.service.ts` |
| A number-only audit record per stream (sentences, released, interrupted, voice) | `AnswerStreamService.record` |
| The two routes listed as the assistant's own in the chat-coverage guard, **for the owner to approve** | `ai-logging/chat-coverage.ts` |

## Behaviour (as built, all tested)
- A sentence is sent only after the answer is **finished, checked and stored**; M13.4 D2 stands. What this gives is a phone that can start speaking at once and a way to interrupt, **not** a shorter wait for the answer.
- A spoken turn goes straight to an answer only when the transcript is clear (confidence at least 0.7, nothing to repeat, **no number, dose or date**). Otherwise she sees the words first (`confirm`) or is asked to say it again (`repeat`). An urgent message is answered at once with the reviewed guidance. Anything that could become a record still ends in a draft she confirms.
- No language is chosen by her; the language of each message decides the language of its answer (M13.7 D2) and the conversation's earlier messages and permitted memory are used as in the ordinary route.
- A stream's status line is sent when it opens, so an early refusal (no consent, not her conversation, a limit) arrives as an `error` event carrying the usual code and status; a missing login is still a plain 401.
- Cutting in: the app closes the stream; nothing more is sent; the server records the numbers. A cut-in during the model call is noticed when the answer is ready (the answer is stored, and asking again with the same client message id returns it).

## Verification
Unit `answer-stream.spec.ts` (27 tests: splitter round trip in English, Hindi, Telugu, Kannada, decimals, abbreviations, lists, very long text; the stream; the turn decisions; waiting); e2e `voice-stream.e2e-spec.ts` (8 tests: typed stream equals the stored answer, errors as events, a clear turn stored in her conversation, a dose stops at confirm and asks nothing, number words as digits, no voice consent, waiting for the last answer, cutting in with a real connection). The safeguard removals and four-time-zone runs are recorded in the [S1c stage record](S1C-STAGES.md) (the same run covered both). Full run: see that record.

## Not built (plan B7)
The model's own streaming; partial transcripts while she is still speaking (the app cuts a recording at a pause and sends each piece as a turn); a synthetic voice (the phone's own; M13.8 is deferred by the owner); real recordings.
