# W20: Conditions, and Google sign-in on the website

Designed and built 2026-12-25 on the owner's request. **Waiting for review.** Nothing committed. No backend change, no database migration. No milestone status changed.

Screens built: 20 of 65 (counted as in W13). Conditions opens from Today, beside Medicines.

## Conditions
- `components/Conditions.jsx`, `app/conditions.css`, `lib/conditions.js` with tests.
- One ribbon for each condition across her years: solid from when she was told, fading in without a date, dashed while being checked, thin when quiet, ended when over.
- Add, change, mark as over, remove; start or turn off a condition's space; answer a question from one of her reports.

### Backend used (all existing)
- `/health/conditions`, `/health/profile/me/modules`, `/health/modules/:key` (counts only), `/health/condition-mentions` and its `/answer`.

### Rules it follows
- FEMME never adds a condition itself. "No, I wonder if I do" adds nothing and offers Log.
- A space is switched on only by her. Turning it off deletes nothing.
- "Being checked" asks for no date: the backend's only date means "diagnosed", so another date there would be false on her timeline. The design had asked when the checks began.
- A date known more exactly elsewhere is not made vaguer by an unrelated change.
- Removing says what is lost: links, and check-ins about it.

### Limits
- The spaces have no screens yet (22 to 28); the sheet says so.
- Undoing a condition's removal is not possible, so it asks first.

## Google sign-in on the website
- `lib/google.js` with tests; `components/LiveFlow.jsx`, `components/Stage.tsx`. The phone app keeps its own account picker.
- She goes to Google's page and returns to `/` with a signed identity token after `#`, which is removed from the address at once. Only `openid email` is asked for. State and nonce are checked in the browser; the backend checks the token as before (ADR-124).
- **Needs the owner:** the web client in Google Cloud must list `http://localhost:3000/` under Authorized redirect URIs. Until then Google answers `redirect_uri_mismatch`. Any later website address must be added too.
- The backend does not check the nonce (known since W2).

## Checked
- `npm test`: 168 passed. Type check clean. Phone and website builds both succeed.
- Conditions, live on the new-user test account: add, failed save and retry (one record), undo, own words, duplicates, future date, change, mark as over, remove, space on and off, back at each step, Log on top, Today and Calendar, failed load. One crash found and fixed (opening "Change this").
- The Android app file was rebuilt from this code (it was a day old). Not installed.
- With made-up answers in the browser only: several conditions, the report question, sizes 320 and 1440, night.
- Google: the button reaches Google; a cancelled, tampered, late or repeated return is refused.
- Not checked: a complete Google sign-in on the website (needs the address above), the rebuilt phone app on a phone, a real report question, a real phone, a screen reader.
