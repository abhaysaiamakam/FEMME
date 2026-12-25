# S1 audit: voice backend

2026-12-20. Read-only. Nothing built, nothing changed. Next in W8 after M13.7. The owner set the payment, key and verification of the local-model and spending-cap work aside for later ("do this later"): that work is recorded in [AI-LOCAL-MODEL-AND-BUDGET](AI-LOCAL-MODEL-AND-BUDGET.md) and still needs its full verification run and a fresh backup.

## What the requirements ask
| Requirement | What it says | Backend half |
|---|---|---|
| INP-002 | she describes things by voice ("my period started today"); FEMME finds the information, asks follow-ups, prepares structured records; confirmation before saving | transcript to a draft through the existing M13.5 reader and confirmation |
| AI-035, AI-036, AI-037 | voice is a primary way in; she can log, ask, request summaries, set reminders, **receive spoken answers**; plain language, follow-ups when incomplete | same text pipeline over a transcript; answers returned in a form that can be spoken |
| AI-064 | voice evaluation: accuracy, accents, regional languages, medical terms, noise, mis-transcription, **she can always review and correct what was captured**, language switching, sensitive talk | a transcript she reviews and corrects before use; an evaluation suite per language |
| AI-038 | voice, text, images and documents together | S1 is the voice part; S2 images |
Phone capture and the screens stay mobile (M15.4). S1 is the half the server owns.

## What exists today
| Fact | Where |
|---|---|
| No audio, speech or transcript code anywhere in the backend | grep over `backend/src` |
| The whole text path is ready for a transcript to enter: urgent-symptom screen, conversational reader, drafts with confirmation (two confirms for clinical items), answers in en, hi, te, kn, language read from the text | M13.4 to M13.7, M13.10 |
| Private file storage for uploads (documents, pregnancy photos), staged-upload cleanup | `private-storage/` |
| One AI consent purpose (`AI_HEALTH_ASSISTANCE`) and separate ones for memory and category access; no purpose for voice | `consent-purposes.ts` |
| The model door (`AiGateway`) is text only; providers are swappable behind it; a spending cap now exists for the paid one | `ai-platform/` |
| This machine has `ffmpeg` and macOS voices for **Hindi, Telugu, Kannada and Indian English** (`say`), so test speech in all four languages can be made for free; no speech-to-text engine is installed | machine check |
| Anthropic's pricing page lists text and image models only; I know of no speech-to-text service there | pricing page, 2026-12-20 |

## Findings
**F1. Audio is a new kind of sensitive data.** A voice is personal and can identify her. It must not be kept by default, must have its own consent, and must never skip a text safeguard.
**F2. A mis-heard word is a wrong record.** "50 mcg" heard as "15 mcg" would be a medicine error. Voice therefore always goes through a transcript she sees and can correct before anything is read from it, and numbers, dates and medicine names are called out for a second look.
**F3. The urgent-symptom screen must run on what was heard**, at once, so an urgent statement spoken aloud gets the same fixed urgent notice as a typed one (never a chat reply).
**F4. Audio files are an attack surface** (oversized files, malformed containers, a crafted file aimed at the converter). Conversion must use fixed arguments, no shell, a time limit and a size limit.
**F5. Quality in Telugu and Kannada speech is unknown** until measured, and recorded real voices (accents, noise) will be needed later; synthetic speech proves the pipeline, not real-world accuracy.

## Proposed decisions (recommended answer first; nothing applied)
| # | Decision | Recommended |
|---|---|---|
| D1 | Shape | One request: audio in, transcript out. She reviews and corrects it; only the confirmed transcript enters the existing text pipeline. No streaming in S1. |
| D2 | Audio retention | Audio is **not kept**: converted and transcribed in a temporary file removed straight after (even on failure); only the transcript is kept, under her conversation retention. |
| D3 | Speech-to-text engine | An adapter with `disabled` (default), `fake` (tests) and `local` (whisper.cpp on this machine, free, no key). A hosted engine can be added later behind the same door with its own spending cap. |
| D4 | Languages | English, Hindi, Telugu, Kannada, detected automatically per recording; the transcript's language is read again by the existing language reader. |
| D5 | Spoken answers | S1 returns each answer as plain **speakable text** with its language (numbers and dates written out, no symbols) for the phone to speak with its own voice. A speech-synthesis adapter (disabled by default) is defined but the real voice, and any consented loved-one voice, belong to M13.8. |
| D6 | Limits and safety | 60 seconds and 10 MB; wav, m4a, ogg or webm, mp3; converted by ffmpeg with fixed arguments, no shell, a 20-second limit; rate limited per account; refused with a plain message otherwise. |
| D7 | Consent | A new consent purpose `AI_VOICE_INPUT` (separate from text assistance, revocable, default off); withdrawing it stops voice at once. Policy text stays a draft placeholder like the other AI consents. |
| D8 | Checking what was heard | The transcript is always returned for review; numbers, dates and medicine names in it are flagged ("you said 50: correct?"); a low-confidence transcript asks her to say it again. |
| D9 | Evaluation | A suite per language: synthetic speech from `say`, with noise and speed added by ffmpeg; word error rate, number and date accuracy, language identification, and an urgent-phrase set spoken aloud. Results are recorded as a baseline, not as a claim of real-world accuracy. |
| D10 | Left out of S1 | Phone capture and screens (M15.4), voiceprints or speaker identification (never), the loved one's voice (M13.8), continuous conversation, any storage of audio. |

## Open and owner-facing
- Real recorded speech in the four languages, from native speakers with consent, is needed before any accuracy claim (like DD-047 for text).
- Voice data under data-protection law is a legal question, deferred.
- Whisper's Telugu and Kannada quality will be measured, not assumed; a weak result would be reported, not hidden.
- Installing whisper.cpp and a model means downloading files (a few hundred MB to a few GB): I will ask before downloading.
