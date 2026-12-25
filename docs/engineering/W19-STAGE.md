# W19: Medicine detail and reminders

Designed and built 2026-12-25 on the owner's "build it". **Waiting for review.** Nothing committed. No backend change, no database migration. No milestone status changed.

Screens built: 19 of 65 (counted as in W13). It opens by tapping a medicine in Medicines (W18). A medicine reminder in Notifications now opens Medicines.

## Built
- `components/Medicine.jsx` (inside `components/Meds.jsx`, so both share the same records), more in `app/meds.css` and `lib/meds.js`, with tests in `lib/meds.test.js`.
- Four weeks as a blister pack, Monday to Sunday, with arrows further back. Any day can be corrected.
- Reminders for each medicine: on or off, on time or 10, 30 or 60 minutes before, pause, and noting an unanswered one as "not confirmed". For all medicines: pause every reminder, name the medicine in emails, email during quiet hours.
- When a reminder has come: "I took it", "Skip this one", or again in 10 minutes, 30 minutes or 1 hour.
- What she noticed (side effects): add, change, remove.
- What it is for, how to take it, who gave it, since when.

## Backend used (all existing)
- `/health/medications/:id/reminders`, its `/history`, `/health/medication-reminders/preferences` and `/:id/snooze`, `/health/medications/:id/reactions`, and the medicine's own fields.
- An answer to a reminder is saved as an ordinary dose, so it can be undone. The `/answer` address is not used.

## Rules it follows
- No score, no streak, never "missed". A dose FEMME noted itself reads "Not confirmed. Did you take it?"
- The screen says a reminder can come late or not at all, and to set an alarm as well (`dependableAlarm` is false: no phone push exists).
- A reminder card shows for 12 hours, and goes once the dose is marked.
- A side effect is only kept, never judged. The 112 line for trouble breathing or swelling is always in that sheet.
- A start date known only to the month stays that way unless she changes it.

## Limits
- Stopping a medicine cancels a snoozed reminder, by the backend's own rule. Undoing the stop does not bring that one back; the next dose is reminded as usual.
- After changing times, the server plans the new reminders within about a minute.
- FEMME does not act on a severe side effect by itself: there is no clinician-approved rule.
- The wording, including the 112 line, is not clinically reviewed.

## Also fixed
- No dose is shown from before the day she says she started, because the backend refuses to keep one.
- Today or Calendar, tapped in Medicines opened from Notifications or Follow-ups, now goes there directly.

## Checked
- `npm test`: 156 passed. Type check clean. Phone and website builds both succeed.
- Live on the new-user test account: pack, earlier weeks, fixing a day, a real reminder from its notification to "I took it", skip and undo, reminder settings, side effects (add, change, remove, undo, failed save), details, stop and undo, a when-needed medicine, and Today from a medicine opened by a notification.
- Sizes 320, 390 and 1440, and night on desktop. Asha's Metformin page opened, nothing changed.
- Snoozed reminder coming back: a reminder snoozed for 10 minutes came back, with a new notification and the card (sent in the server's next pass, about a minute later).
- Not checked: a real phone, a screen reader, two devices changing the same medicine at once, the after-birth account, reminder emails.
