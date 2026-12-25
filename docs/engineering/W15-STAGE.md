# W15: Mood and journal

Designed and built 2026-12-25 on the owner's "Build it". **Waiting for review.** Nothing committed. No backend change, no database migration. No milestone status changed.

Screens built: 15 of 65 (counted as in W13). It opens from "Energy, stress and journal" on Today and in Log, from "Moods and journal" in the Calendar, and from the day page.

## Built
- `components/Mood.jsx`, `app/mood.css`, `lib/mood.js`, with tests in `lib/mood.test.js`.
- One day: five faces, a few words, "My mood has changed" (a second mood, the first is kept), energy, stress, journal pages, any earlier day.
- After a low mood today: a slow minute of breathing, writing it down, or talking to someone.
- Look back: a month as a picture (mood, energy or stress) with her period behind it, days in each mood, her pages.
- Who can see this: four facts, each checked against the backend code.

## Backend used (all existing)
- `/health/check-ins` and `/quick` for mood, energy and stress; `/health/journal` for pages; `/health/cycles/history` for the period shading.
- A safety rule that matches a saved check-in shows its published text first.

## Rules it follows
- Ratings are counted and shown, never averaged, scored or judged. No warning is raised by counting low days.
- A choice shown on screen goes back if the server did not save it. Unsaved journal words stay on screen after a failed save, and closing asks first.
- The journal is never shared, never read by FEMME AI and never used for insights.

## For review
- **Not clinically reviewed**: the "Would something help" words, the after-birth paragraph and the breathing text.
- Tele-MANAS 14416 is written in the app, as 112 already is. The published help list in the demonstration has no real number. A real release should take it from verified, dated content.

## Checked
- Frontend: `npm test` passed (117); type check, website build and phone (static) build clean. The backend was not changed, so its tests were not run again.
- Built-in browser, real API, new-user test account: every action above, a failed save, back button, the ways in, Today updating, and 124 records across three months. Everything created was removed.
- Postpartum test account: a low mood shows the server's safety text first; the entry was removed.
- 320, 375 and 1440 wide, and night colours.
- Not checked: a real phone, its keyboard, a screen reader, the full six breaths to the end.
