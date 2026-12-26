# The phone app, one-command start and the doctor summary

Built and tested 2026-12-26 on the owner's request. **Waiting for review.** No milestone, requirement, risk or rule status changed. No migration, route or rule changed.

## Built
- **One command** (`start.sh`): opens Docker, starts FEMME, opens a phone address, reconnects it, keeps the laptop awake. `--backup` and `--local`.
- **Phone address**: a temporary Cloudflare address by itself, or a permanent one through a free Worker (`phone/worker.js`) and the owner's own tunnel. [Guide](../PHONE-APP.md).
- **Android app 1.1**: asks once where FEMME is, so one file works with any address. Android's Back button, keyboard, clock and battery colours, notches, splash and icon.
- **FEMME AI cards** have a switch, "Yes, this is right". Save stays off until it is on.
- **Doctor summary** redrawn: patient box, at a glance, her questions, what her records show, tables, two charts.
- **Prepare for my visit** (Insights) opens the summary with the finding and her reason already in it. Before, the card promised the finding and the summary left it out.

## Faults found and fixed
- Android's web view left strips undrawn beside soft shadows, so pieces of the last page showed on Documents. Touch screens now get crisp edges (`app/globals.css`).
- The doctor summary: a nearly empty page, raw codes, the prepared date in the wrong time zone, findings cut at 20, no pregnancy week.
- The demo limits for signing in were too low for showing several women in a row; raised in `docker-compose.yml`, the demonstration only.

## Checked
Android 17 emulator, through a Cloudflare address: a new account and its questions, first day, FEMME AI entry saved and shown on Today, Asha, Priya, 24 screens, upload of a PDF and its values, doctor PDF, a wrong address refused, a right one remembered, staying signed in after closing. Google's own sign-in window opens; choosing an account was not possible on the emulator. Unit tests: backend 3,687, website 396. Reports against a real database: 25.

## Known limits
- Not tried on a real phone in this round, nor with the permanent address (it needs the owner's Cloudflare account).
- The app is signed with the development certificate: fine for installing by hand, not for the Play Store.
- `start.sh` is for macOS and Linux. On Windows, use `docker compose up --build`.
- No urgent-text rules are approved in the demonstration, so FEMME AI treats "I have chest pain and I can't breathe" as an ordinary symptom. Needs the owner's decision.
- The new Hindi, Telugu and Kannada words of the summary are drafts.

## Voice and sample papers (26 December 2026)

- **Voice:** `backend/Dockerfile` has an optional `demo-voice` stage (whisper.cpp 1.9.6, pinned by checksum, and ffmpeg). `docker-compose.voice.yml` uses it, and `start.sh` adds that file when the speech model is on the computer. Without the model nothing changes. If voice cannot be built, FEMME starts without it. No application code changed for this.
- **Measured** on the owner's laptop, computer voices: five English sentences right, 2.6 to 2.8 s each. One Hindi sentence came back with spelling mistakes. Near-silence was refused, not guessed.
- **Android emulator:** microphone permission, refusing it, listening, reading back, sending, and the unsaved entry. The sentence was fed into the app's recorder; nobody has spoken into a real phone yet.
- **Fixed:** the chat showed through the speaking screen as a hairline (`app/talk.css`).
- **Sample papers:** `docs/sample-reports/`, made by `make.py`. The reader found 32 of 32 values; the blurred photo gave none. A photo of a three-row table could not be read reliably, so there is none in the set.

## Updating from inside the app (26 December 2026)

- **What:** the website serves `phone/latest/` at `/api/phone-app` (version, checksum) and `/api/phone-app/file`. `AppUpdatePlugin.java` fetches over HTTPS only, and uses the file only when its checksum, package and version are as told. Android then checks the signature and asks her.
- **Emulator:** no offer on the opening scene; offered on Today; Later; the permission page; Android's "Update this app?". There Play Protect wanted to send the app to Google, so that step was left to the owner and version 1.3 was put over 1.2 directly: still signed in, no further offer.
- **Fixed on the way:** a sign-in could be lost when the app was stopped soon after it (Android writes cookies late). `MainActivity.onPause` now writes them at once.

## Your year, and talking with FEMME AI (26 December 2026)

- **Your year** (`Year.jsx`, `Garden.jsx`, `lib/garden.js`, `lib/year.js`): reads `GET /health/wrap`, which already existed. The garden was redrawn at the owner's word ("so dull"): moonrise, moving plants, fireflies for the weeks she logged. Each part is painted once and then only moved. Reached from Today, and from You; Today mentions it in December and January. The shared picture holds only the garden and the number of days.
- **Conversation** (`TalkVoice.jsx`, `lib/kind.js`, `lib/voice.js`): it finds the end of her sentence by the pause (1.3 s, against the room's own noise), then uses the existing transcription, message and draft routes. No backend change. Kindness is fixed wording in `lib/kind.js`; what is said about her health comes only from the checked answer. A spoken yes saves only an ordinary entry whose every value was read out; clinical statements and settings still need the chat.
- **Self-harm words** open the existing Help list and stop the conversation. This is FEMME's own wording, not clinically reviewed. The owner should have it reviewed.
- **Local model tried and not used:** gemma4:12b through Ollama took 6 to 12 s, and the output guard rejected 4 of 4 answers. The guard was not loosened.
- **Checked:** Chrome with computer-spoken clips: 17 turns, 2.6 to 3.2 s from pause to answer, feelings, headache, saving, sleep, next period, relaxing, goodbye. Android 17 emulator: two turns with its built-in voice, the microphone reopening after each turn, saving and sharing the picture. Garden at 60 frames a second in both.
- **Not tried:** a person's own voice in a noisy room, a real phone, and a conversation in Hindi, Telugu or Kannada.
- **Fixed on the way:** `Learn.jsx` imported the voice from a file that no longer had it, which stopped the production build.
