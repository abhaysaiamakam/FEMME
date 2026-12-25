# S1 stages: voice backend

2026-12-20. Built under the frozen [plan](S1-PLAN.md) (SHA-256 `ad983adde34c8456ac9c5ff665d8037d647519a9a81a0ee037dbfbc4ac512ff5`) after the [audit](S1-AUDIT.md). Backend only, synthetic data, test database only. **No key, no real model, no download.** Nothing committed. No milestone status changed.

## What was built
| Part | Where | Plan |
|---|---|---|
| Audio checks: file type from its first bytes, 10 MB and 60 s limits, ffmpeg with fixed arguments, no shell, the reader forced for the kind, only local files allowed, a 20 s limit; everything written is deleted, even on failure | `voice/audio.ts` | D2, D6 |
| Speech engine door: `disabled` (default), `fake`, `local` (a whisper.cpp command, no key); the fake never runs in production; production needs an explicit yes | `voice/speech-engine.ts` | D3 |
| Voice service: consent first (new `AI_VOICE_INPUT` and text assistance), a rate limit of 10 a minute, the transcript with its language read by FEMME (mixed and romanised kept), the urgent-symptom check on what was heard, numbers, doses and dates flagged in four scripts, a repeat request for nothing heard, an unsupported language or low confidence; audit holds numbers only | `voice/voice.service.ts`, `voice/voice-review.ts` | D1, D4, D7, D8 |
| Routes: `POST /ai/voice/transcriptions` (multipart `file`) and `POST /ai/voice/speakable` | `voice/voice.controller.ts` | D1, D5 |
| Speakable text (markup, links and symbols removed, English units written out; the words unchanged) and a disabled speech-synthesis door | `voice/speakable.ts`, `voice/speech-synthesis.ts` | D5 |
| New consent purpose `AI_VOICE_INPUT` (separate, revocable, default off, draft text) and its access purpose | `consent-purposes.ts`, `access-purposes.ts` | D7 |
| Evaluation: 40 made-up phrases (10 per language: numbers, doses, mixed, urgent bleeding), spoken by the machine's own voices with noise and speed changes; word error rate, number accuracy, language identification; a real run only when an engine is installed | `eval/voice/phrases.json`, `voice/__tests__/eval/` | D9 |

## What the owner's real-time vision maps to (amendment A1)
Language by what was said, mixed and romanised speech, history, the orchestrator, consent and authorised retrieval all work because a confirmed transcript enters the **existing** message route. Live streaming speech in, interruption and streaming answers are **not built**: M13.4 D2 says an answer is checked whole before any of it is shown. They are put to the owner as a proposed follow-on, S1b, not added to the tracker.

## Checks
| Check | Result |
|---|---|
| Unit | **3028 passed, 1 skipped** in 213 files (the skip is the real-engine evaluation, which runs only when an engine is installed) |
| End-to-end | route sweep 4 of 4, then 220 files: **2840 passed, 1 skipped** |
| Python | 1487 passed; ruff clean |
| Safeguard removals | 15 of 15 caught (consent, file type, protocol limit, forced reader, temporary files, size, length, urgent check, rate limit, audit content, low confidence, fake in production, engine default, review flags, units written out); the first run missed two because their tests were too weak (the urgent check and the audit content), which were strengthened and the two removals re-run |
| Four time zones | voice and AI-platform units 82 pass, voice e2e 9 pass, in UTC, Los Angeles, Kolkata and Auckland |
| Lint, tsc, build, openapi, schema, ruff, trace, threat model (row T75, 0 problems), secret scan | lint 11 (baseline), tsc and build clean, API documents up to date (278 paths), schema no difference, traceability 0 problems, secret scan on the 60 changed files: none |
| Code fingerprint before and after | `34e9652451c37ed90419f5454fc4cba236522426b31b5a7a5ae5f3aff203413f`, identical before and after |
| Verification run | 04:24 to 04:42 UTC on 2026-12-20; the verification script was rebuilt from the earlier one |

## What the first two full runs found (all from my additions, none a defect in accepted code)
1. The chat-coverage guard (M13.10 D7) wanted an entry for each new write route: two exemptions added, **for the owner to approve**.
2. The new consent purpose needed its draft placeholder policy: a data-only migration `20261220100000_ai_voice_input_policy`, applied to the test database only, and the pinned count of active consent purposes in `consent-bootstrap` raised from 12 to 13 in five places.
3. The API document had been regenerated against a stale build: regenerated.
4. Every migration needs a rollback script (46 migration-related test files failed without it): `prisma/rollback/20261220100000_ai_voice_input_policy.down.sql` added.
The failed runs' logs are kept in the working notes; the run above is the record.

## Measured with a real engine (2026-12-20, after acceptance, with the owner's approval to download)
Engine: whisper.cpp 1.9.6 (Homebrew), run as the `local` engine. Models from Hugging Face `ggerganov/whisper.cpp`, checksums matching the published ones: `ggml-small.bin` (488 MB) and `ggml-large-v3-turbo-q5_0.bin` (574 MB), kept in `~/femme-models/whisper`, outside the project. Speech: the 10 made-up phrases per language spoken by the machine's own voices (clean and with added noise). Mean word error rate (0 is perfect, 1 means every word wrong), numbers heard, and whether the heard text was read as the right language:

| Language | large-v3-turbo, engine detects language | large-v3-turbo, language told | small, engine detects | small, language told |
|---|---|---|---|---|
| English clean / noisy | 0.06 / 0.07, numbers 7 of 8, language 10/10 | same | 0.06 / 0.06, numbers 8 of 8 | same |
| Hindi clean / noisy | 0.26 / 0.33, numbers 2 of 4 and 3 of 4 | 0.26 / 0.23 | 0.47 / 0.49 | 0.47 / 0.54 |
| Telugu clean / noisy | 1.08 / 1.15, **language right 0/10** | 0.91 / 0.99, language 6 to 7/10 | 1.10 / 1.17, language 0/10 | 1.05 / 1.31 |
| Kannada clean / noisy | 1.19 / 1.21, **language right 0/10** | 0.58 / 0.59 | 1.28 / 1.00 | 1.28 / 1.00 |

**Reading:** English works well. Hindi is usable but mediocre. **Telugu and Kannada are not usable with these Whisper models**: when left to detect the language, the engine calls Telugu speech Tamil (so FEMME asks her to repeat) and writes Kannada and Telugu in the wrong script; even told the language, the Telugu text is mostly wrong. Caveats: the speech is machine-made (real voices may do better or worse), and a spoken "five" may be written as a word where a digit was said, which lowers the number score. This is a baseline, not a final verdict, but it means **voice in Telugu and Kannada needs a different engine** (a hosted speech service, or an open model made for Indian languages, which I have not tested) before it can be offered; until then she can type in those languages. The measurement also showed the first adapter hid the engine's language report (a quiet flag); that was fixed and the hint argument for evaluation added, with tests.

## A second engine tried: AI4Bharat IndicConformer (2026-12-20, owner: "Yes, test one")
Models: AI4Bharat's IndicConformer for Telugu, Kannada and Hindi (MIT licence), exported to ONNX by `OpenVoiceOS-Model-Exports` on Hugging Face (`model.int8.onnx`, about 131 MB each, checksums matching the published ones), run with the PyPI package `onnx-asr` 0.13.0 in a separate environment in `~/femme-models/indic-asr`, outside the project. Same made-up phrases and voices, on this laptop's processor, about 0.4 to 0.5 seconds a phrase. The measuring script (not part of the product) is `indic-evaluate.py` in the working notes.

| Language | Mean word error clean / noisy | Whisper large-v3-turbo, for comparison (language told) |
|---|---|---|
| Telugu | **0.18 / 0.14** | 0.91 / 0.99 |
| Kannada | **0.07 / 0.08** | 0.58 / 0.59 |
| Hindi | **0.20 / 0.22** | 0.26 / 0.23 |

**Reading:** these models are the right engine for Telugu and Kannada, and about as good as Whisper for Hindi. Read the transcripts: most remaining "errors" are spoken numbers written as words ("యాభై ఎంసిజి" for "50 mcg", "ಅರವತ್ತೆರಡು ಕಿಲೋ" for "62 kg") against a reference written in digits, so the real accuracy is better than the table, and the number score of 0 of 4 is the same artefact. Caveats: machine-made speech, small sample, not real voices.

**Two things still needed before this can be used in FEMME (not built; for the owner to decide):**
1. **Language detection.** Each of these models is for one language and has no detector, while FEMME never asks her to pick a language. A way to choose among English, Hindi, Telugu and Kannada from the sound is needed (for example running the candidates and keeping the most confident, or a small detector for the four).
2. **Number words to digits.** A transcript with "యాభై" or "पचास" needs turning into 50 before the numbers, doses and dates can be flagged and read (an inverse text normalisation for the four languages).
Plus an engine adapter that runs the Python command the way the Whisper one runs, and a decision on whether the product depends on a Python runtime for speech.

## Departures from the plan
1. **No real engine was measured.** No speech engine is installed and none was downloaded, so word error rates for Telugu and Kannada are unknown. The harness and the converter are proven with synthetic speech and a stand-in engine.
2. **Dose flags needed native units.** The first version only knew English units, so Hindi, Telugu and Kannada doses were flagged as plain numbers; the unit list now covers all four languages.
3. **Two small additions the plan did not name:** the placeholder consent policy migration and its rollback script (needed by the consent and migration tests).
4. **Recordings of real speakers, accents and noise are not covered.** Only machine-made speech was used.

## Left for the owner
- Install and measure an engine (I will ask before downloading whisper.cpp and a model); real recorded speech from native speakers; native review of the phrase set.
- The S1b proposal (real-time conversation) and whether M13.4 D2 stays.
- A consent policy text for `AI_VOICE_INPUT` (draft placeholder) and the legal view on voice data.
