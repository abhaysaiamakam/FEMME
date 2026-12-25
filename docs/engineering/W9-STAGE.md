# W9: Notifications

Built 2026-12-25 on the owner's "ok wire it, leave garden and just wire notifications thing", from the design row on the canvas. **Waiting for review.** Nothing committed. No backend, API or database change. No milestone status changed. The year wrap (screen 10) is designed and, on the owner's word, not wired.

Screens built: 10 of 65 (screen 9). The bell on Today opens it, and it lies over Today.

## Built
- `components/Notices.jsx`, `app/notices.css` (it shares the Follow-ups styles), `lib/notices.js` (pure) with `lib/notices.test.js` (6 tests).
- New and earlier notifications (`/notifications`, `/notifications/:id/dismiss`), counted by the same rule as the bell: due, and not held back. "Clear all" leaves sign-ins until she answers them.
- Where each leads: check-ins, reminders and what FEMME noticed open Follow-ups; medicine reminders open Quick log at medicines; a document says that screen is still to come; anything unknown shows the server's own words.
- **"Was this you?" on a new sign-in.** "No" explains, then uses `/auth/lockdown`: the account is locked, every session ends (this one too), shares stop and the reset link is emailed.
- Quiet hours and the daily limit (`/notifications/settings`), and each kind on, quiet until tomorrow, quiet for a week or off (`/notifications/categories/:category`), with email as a choice (`/health/profile/me/preferences/notifications`). Account safety is shown as always on.

## Different from the design
- "No" locks the account instead of opening a password form: the server has no way to change a password while signed in, and the lock is the stronger protection.
- A cleared notification cannot be brought back on the server, so there is no Undo. It stays under Earlier.
- News about FEMME starts off, as the server has it.
- The words under the settings say notifications arrive in FEMME and by email for now, because push to a phone does not exist yet.
- A check-in older than a day says it has passed, instead of asking for an answer.

## Known limits
- No push to phones: nothing appears on a phone's own lock screen yet. That is backend and Android work.
- Quiet hours follow the time zone kept with her account. The screen says so when the device's clock differs; changing the zone belongs to screen 56.
- A pause ends at 8 in the morning by the device's clock.

## Checked
- `npm test` 70 passed; type check, website build and phone (static) build clean.
- Built-in browser, real API, demonstration accounts. New user: quiet hours off, equal times refused, new times, amount, every choice for Reminders, news on and off, email, clear one, clear all, answer (opens Follow-ups and comes back), Yes, "It was me after all", failures while clearing and saving, back button, Escape, Log and Calendar from the bar.
- A throwaway account: a second device's sign-in arrived, "No" locked the account, the email arrived, the old password was refused, and the screen went to sign-in.
- 320, 390 and 1440 wide, and night colours.
- The new user's settings were put back; their notifications stay cleared. The throwaway account stays locked in the demonstration database.
- Not checked: a real phone, a screen reader, a medicine reminder or document notification arriving for real, "Show older" with more than 50, and choosing a new password from the lock email.
