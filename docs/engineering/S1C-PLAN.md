# S1c plan (draft, for the owner's decisions): Indian-language speech

2026-12-20. Written at the owner's word ("Plan it") after the [S1 stage record](S1-STAGES.md) showed Whisper unusable for Telugu and Kannada and AI4Bharat IndicConformer usable. **Approved and frozen 2026-12-20** (owner: "can you finish s1c and s1b in one continuous cycle ... make it strongest possible", read as approval of the recommended answers D1 to D8 and of the additions below; SHA-256 recorded in the README). Backend only, synthetic made-up speech, no key. No download is needed (the models are already on this machine). S1c is a follow-on to the accepted S1; it is not in the tracker and would not change a status.

## What the evidence says (all on machine-made speech, 10 phrases per language, clean and noisy)
| Question | Finding |
|---|---|
| Which engine per language? | English and Hindi language detection: Whisper large-v3-turbo, 10 of 10 right in both. Telugu, Kannada, Hindi transcription: IndicConformer, word error 0.14 to 0.18, 0.07, 0.20 (Whisper: about 1.0, 0.58, 0.25). |
| Can the language be found without asking her? | Whisper alone cannot (it calls Telugu Tamil, 0 of 10). **Spike:** running the three Indic models and keeping the most confident one picked the right language **58 of 60 times**. That confidence cannot separate English from Indic speech (English scored as high as Indic), so English has to be told apart another way: Whisper's own detection. |
| Spoken numbers | IndicConformer writes them as words ("యాభై", "पचास"), so a dose like "50 mcg" would arrive as words and miss the number and dose flags. |
| Speed | about 1.3 s for Whisper plus about 1.3 s for the three Indic models, on this laptop. |

## Proposed decisions (recommended answer first; nothing applied)
| # | Decision | Recommended |
|---|---|---|
| D1 | Routing | A router engine: Whisper (turbo, quantised) hears first. If it is confident the language is English, its transcript is used. Otherwise the three Indic models each decode and the most confident wins, provided it passes a floor; if none passes, she is asked to say it again. She never picks a language. |
| D2 | How the Indic models are run | A small Python command in the repository (`backend/voice-indic/`, source and pinned requirements only, **no weights**) that the backend runs with fixed arguments and no shell, exactly as it runs Whisper, returning JSON (text, language, confidence). The model folder comes from configuration. Production packaging of a Python runtime is left to the deployment work. |
| D3 | Spoken numbers | A pure, tested function that turns number words into digits in Hindi, Telugu and Kannada (zero to 99,999, tens and the irregular Hindi forms), applied to the transcript; the **original words are returned too** so she can see what was heard. The word table is a draft for native reviewers. The existing number, dose and date flags then work. |
| D4 | Mixed-language speech | The Indic models write English words in the native script ("పీరియడ్స్", "थायरॉक्सिन"). S1c adds mixed phrases to the evaluation and measures them; it adds no special handling unless the measurement shows a failure. |
| D5 | Evaluation | Extend the voice suite: detection accuracy per language and condition (clean, noisy, fast), word error after number normalisation, number accuracy, mixed phrases, and the spoken urgent phrases. Results pinned as a baseline; the goal I will report against (not a claim): detection at least 95% and word error at most 0.25 for each of the four. |
| D6 | Safety | Unchanged and still first: nothing is saved until she confirms; the urgent-symptom check runs on the transcript and tries every approved rule whatever language was chosen (a wrong language choice cannot skip it). A low-confidence, disagreeing or unsupported result asks her to repeat. The number conversion never hides the original words. |
| D7 | Supply chain | The models are MIT-licensed AI4Bharat weights, but the ONNX files are a **community conversion**. Pin each file's SHA-256 in configuration and refuse to start the engine if it does not match; record the provenance; a later step can convert from AI4Bharat's originals. |
| D8 | Left out | Streaming (S1b), speaker features, a synthetic voice (M13.8), real recorded speakers (needs consented native-speaker recordings), packaging a Python runtime for production. |

## Additions made when freezing (owner: strongest possible)
- A9. The router runs Whisper and the Indian-language models **at the same time** (latency), and the English transcript is used only when Whisper is clearly confident it is English; the confidence floor and the margin between the two best Indian-language models are **measured on the evaluation set and the chosen values recorded**, not guessed.
- A10. English number words ("fifty") are turned into digits as well, so the four languages behave the same.
- A11. The transcript field carries the digits; `heardAs` carries the words exactly as the engine wrote them, whenever they differ.
- A12. The model files' SHA-256 are pinned in `backend/voice-indic/models.sha256.json` and checked once per process before the first use; a mismatch makes the engine unavailable (she types), never a silent use.

## Stages
A. The Python command and the router engine (with a stand-in for tests, and the real models for the evaluation). B. Number words to digits in three languages. C. Evaluation, safeguard removals, the docs, the threat row update. D. The full verification, then stop for the owner's acceptance.

## Risks and open items
- Machine-made voices are friendlier than real ones: the numbers here will fall on real speech. Real recordings from native speakers are needed before any claim.
- The confidence floor and the "Whisper is confident it is English" threshold are set from 40 phrases; they will be tuned on more data, not trusted.
- A Python dependency alongside a Node backend is a deployment cost the owner should accept knowingly.
- Native reviewers are needed for the number-word table (DD-047-like).
