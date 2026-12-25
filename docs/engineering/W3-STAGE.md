# W3: Today screen

Built 2026-12-25 on the owner's "Build Today". **Waiting for review.** Nothing committed. No milestone status changed. No backend change.

Screens built: 4 of 65 (introduction, account and sign-in, onboarding, Today).

## Built
- `components/Today.jsx`, `lib/day.js` (records to screen, pure), `lib/lotus.js`, `lib/moods.js`, `lib/icons.js`, `app/today.css`. One layout for phones, one for wide windows; day and night colours.
- The lotus has one petal for each day of the cycle, week of pregnancy, night after a birth, or day of hot flushes. Any other stage shows her last 14 days. Nothing is filled in when a record is missing.
- Working against the backend: mood (save, change, note, undo), "Not now" and its undo, adding steps, reset of layout choices, help, sign out.
- Order, buttons and reasons come from her stage, journeys and quick actions.
- Returning women go straight to Today. A reload or restart keeps her signed in through the refresh cookie.
- Buttons for screens that do not exist yet say so.

## Defects fixed in earlier work (W1)
- **"Skip" on any onboarding question signed her out**, so no later answer was saved. It now passes over that question only.
- Signing out dropped the access token before calling the server, so the server refused it and the session stayed open.
- Several calls renewing the session together could each spend the single-use refresh token. They now share one renewal.

## Checked
- `npm test` in `frontend/web`: 9 passed. Type check, website build and phone (static) build clean.
- Built-in browser, new synthetic accounts in the demonstration database: tracking, pregnant, after a birth, menopause, and one new account taken from sign-in through onboarding to Today. Sizes 320, 375 and 1440 wide. Failed save, focus return, Escape, sign-out.

## Not checked
- On a phone: speed, vibration, the installed app. No new APK was made.
- Adding steps and the "report to check" row (no such record in the test accounts). Perimenopause, motherhood, trying to conceive and pregnancy ended in the browser; pregnancy ended has a unit test only.
- Screen reader by ear.

## Open, for the owner
- **"FEMME noticed" never appears for a new account.** It needs the `PERSONAL_HEALTH_MANAGEMENT` permission and proactive settings switched on; onboarding asks for neither.
- `first-estimate` and the calendar count days in UTC, so between midnight and 05:30 in India the backend is one day behind. Today counts from her own date. Backend not changed.
- When the backend cannot be reached at start-up, a signed-in woman sees the introduction until it is back.
