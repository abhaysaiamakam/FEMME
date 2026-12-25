# S1c stage record: speech in four languages, found from the sound (2026-12-20)

Against the frozen [S1C-PLAN](S1C-PLAN.md) (SHA-256 `128cd8366a2190ef1ff36b92b62789692aef77f0ce4405978863b63e14086840`). Backend only, synthetic made-up speech, no key, no new download beyond what the owner approved. Nothing committed.

## What was built
| Piece | Where |
|---|---|
| Number words to digits (English, Hindi, Telugu, Kannada; 0 to 99, hundreds, thousands to 99,999; the words kept beside the digits as `heardAs`) | `backend/src/modules/voice/number-words.ts` |
| Router engine: Whisper and the three Indian-language models listen at once; English only when Whisper is clearly sure; most confident Indian-language model otherwise, with an agreement bonus and a floor; a low result asks her to say it again | `routed-speech-engine.ts`, `speech-engine.ts` (`FEMME_VOICE_ENGINE=routed`) |
| The Python command for the Indian-language models (fixed arguments, JSON out, no weights in the repository) | `backend/voice-indic/transcribe.py`, `requirements.txt` |
| SHA-256 pins for the nine model files, checked before first use | `backend/voice-indic/models.sha256.json` |
| Transcription result gains `heardAs` | `voice.service.ts` |
| Evaluation: confidence per phrase, route per phrase, fast speech, mixed-language phrases, numbers read after conversion | `__tests__/eval/voice-evaluation.spec.ts`, `eval/voice/phrases.json` |

Configuration for the routed engine: `FEMME_VOICE_ENGINE=routed`, `FEMME_WHISPER_BIN`, `FEMME_WHISPER_MODEL` (the quantised large-v3-turbo), `FEMME_INDIC_PYTHON` (a Python with `voice-indic/requirements.txt`), `FEMME_INDIC_MODELS` (a folder with `te/ kn/ hi/`), optional `FEMME_INDIC_SCRIPT` and `FEMME_INDIC_MANIFEST`. Off unless set; not in production unless `FEMME_VOICE_ALLOW_PRODUCTION=yes`.

## Measured (the real models, this laptop, the machine's own voices; 10 phrases per language, clean, noisy, fast)
| Language | Mean word error clean / noisy / fast | Numbers heard | Language found from the sound |
|---|---|---|---|
| English | 0.05 / 0.06 / 0.05 | 8 of 8 each | 10 of 10 each |
| Hindi | 0.16 / 0.20 / 0.17 | 4 of 4 each | 10 of 10 each |
| Telugu | 0.29 / 0.25 / 0.19 | 4, 3, 4 of 4 | 10 of 10 each |
| Kannada | 0.07 / 0.16 / 0.11 | 4, 3, 3 of 4 | 10 of 10 each |

Against the plan's goals (detection at least 95%, word error at most 0.25): detection met in all 120 cases; word error met everywhere except **Telugu clean (0.29)**. Whisper alone, for comparison, scored 0.58 to 1.2 on Telugu and Kannada and found the right language 0 of 10 times. Speed: about 1 second a phrase with both engines running together (median per phrase 0.9 to 1.1 s).

**Mixed speech** (Hindi, Telugu or Kannada with English words such as "headache", "period late", "thyroid tablet"): the language was right **4 of 4 for Hindi, 4 of 4 for Telugu and only 1 of 4 for Kannada**; the Telugu model often wrote Kannada speech with higher confidence than the Kannada model did. The English words come out in the native script ("హెల్డాష్" for "headache"): the meaning is readable by FEMME's matching only partly, so mixed speech is a known weakness and was **not tuned** (four phrases would be over-fitting; it needs real recorded speech).

Honest limits: the confidence the engine reports says how sure it is of what it wrote, not that it is right (wrong words were reported at 0.9 or more); the voices are machine-made; the sample is 10 phrases a language; the number-word tables are a draft for native reviewers.

## Verification
| Check | Result |
|---|---|
| Unit | **3075 passed, 1 skipped** in 216 files (the skip is the real-engine evaluation) |
| End-to-end | route sweep 4 of 4, then 221 files: **2848 passed, 1 skipped** |
| Python | 1487 passed; ruff clean |
| Safeguard removals (S1c and S1b together) | **29 of 29 caught**, the fingerprint unchanged by the run |
| Four time zones | voice and assistant units 83 passed, 1 skipped (the real-engine evaluation), voice end-to-end 17 passed, in UTC, Los Angeles, Kolkata and Auckland |
| Lint, tsc, build, API documents (280 paths), schema, traceability, threat model, secret scan | lint 11 (baseline), tsc and build clean, API documents up to date (280 paths), schema no difference, traceability 0 problems, threat model 0 problems, secret scan on the changed files: none |
| Fingerprint before and after | `6926453090ea44f4d5ef53ac8520bbd14cd1011614229e9a4344cdd1714209f7`, identical |
| Full run | 05:23 to 05:41 UTC on 2026-12-20 (both S1c and S1b) |

An existing structural test pins the assistant's route count; it was raised from 4 to 5 for the stream route (S1b) with its description, not weakened.

## Open items
Real recordings from native speakers (consent, review); native review of the number-word tables (DD-047-like); mixed-language speech, Kannada in particular; a decision on shipping a Python runtime; packaging and keeping the model files outside the repository; the community conversion of the models (a later step could convert from AI4Bharat's originals). ADR-108 is Proposed.
