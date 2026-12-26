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
