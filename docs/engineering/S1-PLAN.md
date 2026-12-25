# S1 plan: voice backend (frozen on approval)

2026-12-20. Approved by the owner: "Approve as recommended". Backend only, synthetic data, test database only, no real model, no key, no download without asking. No milestone status changes without the owner. Audit: [S1-AUDIT](S1-AUDIT.md).

## Decisions, as approved (D1 to D10)
| # | Decision |
|---|---|
| D1 | One request: audio in, transcript out. She reviews and corrects it; only the confirmed transcript enters the existing text pipeline (the existing message route). No streaming in S1. |
| D2 | Audio is not kept: converted and transcribed in a temporary file removed straight after, even on failure. Only the transcript is kept, as her message, under her conversation retention. |
| D3 | Speech-to-text adapter: `disabled` (default), `fake` (tests), `local` (whisper.cpp command on this machine, no key). A hosted engine can be added later behind the same door with its own spending cap. |
| D4 | English, Hindi, Telugu, Kannada detected automatically per recording; the transcript's language is read again by the M13.7 reader. |
| D5 | Answers come back as plain speakable text with their language. A speech-synthesis adapter is defined (disabled by default) but the real voice belongs to M13.8. |
| D6 | 60 seconds, 10 MB; wav, m4a, ogg, webm, mp3 (checked by file signature, not the name); converted by ffmpeg with fixed arguments, no shell, a 20-second limit; rate limited per account; plain refusals. |
| D7 | New consent purpose `AI_VOICE_INPUT` (separate from text assistance, revocable, default off); withdrawal stops voice at once. Policy text stays a draft placeholder. |
| D8 | The transcript is always returned; numbers, dates and medicine-like words in it are flagged for a second look; a low-confidence or empty transcript asks her to say it again; the urgent-symptom screen runs on what was heard and an urgent result is returned with it. |
| D9 | Evaluation per language: synthetic speech from `say`, with noise and speed changes by ffmpeg; word error rate, number accuracy, language identification, spoken urgent phrases. A baseline, not a claim of real-world accuracy. Runs with the real engine only when one is installed. |
| D10 | Left out: phone capture, voiceprints or speaker identification (never), the loved one's voice (M13.8), continuous conversation, storage of audio. |

## Amendment A1: the owner's real-time voice vision (same message, "take this also")
The owner asks for ChatGPT-style real-time multilingual voice: automatic language recognition, mixed-language speech, context and history, natural replies in the language being used, fluid uninterrupted conversation, streaming, on top of FEMME's orchestrator, consent and record retrieval, "through the voice milestones".
- **Already true or built by S1 as approved:** language read from what was said with no setting (M13.7); mixed-language and romanised speech go through the same reader; conversation history, orchestrator, consent and authorised retrieval are the existing text path, which a transcript enters unchanged, so nothing is duplicated; answers in the language of the turn; spoken-answer text (D5).
- **Not in S1 and not silently added:** live streaming speech in, continuous turn-taking and interruption, and streaming answers. M13.4 D2 (accepted) says **an answer is checked whole before any of it is shown**, because streamed unchecked words could show a diagnosis or a false reassurance before the check. So "streaming" can only mean: speech streamed in with the transcript growing live, and a **checked** answer delivered and spoken sentence by sentence after the whole answer passes. Anything looser would reverse an accepted safety decision, which is the owner's call.
- **Proposed follow-on, not added to the tracker:** "S1b real-time voice conversation" after S1, decisions to be put to the owner then (transport, incremental transcript, interruption, checked-sentence delivery, latency targets, and whether D2 stays). The S1 turn contract is built so that layer can wrap it without change.
