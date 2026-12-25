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
