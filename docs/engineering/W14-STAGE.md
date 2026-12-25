# W14: Symptoms and pain (3D body map)

Designed and built 2026-12-25 on the owner's "Build it", which also approved the detailed body areas in the backend. **Waiting for review.** Nothing committed. No database migration, no change to the API's shape. No milestone status changed.

Screens built: 14 of 65 (counted as in W13). It opens from "Log a symptom" when pain is chosen, and from "Pain on a body map" in Log.

## Built
- `components/BodyView.jsx`: one 3D body that any screen can use. Turn it with a finger, tap a part to go closer, tap the exact area. If 3D cannot be shown, she gets a list.
- `components/Symptoms.jsx`, `app/symptoms.css`, `lib/symptoms.js`, `lib/areas.js`, `lib/body.js`, with tests in `lib/symptoms.test.js`.
- Maps for one thing: headache, pelvic pain, skin and hair, and others by what she tracks and her stage.
- Strength, what it is like, what came with it, when it started; undo; change; remove; places over time; one symptom across her cycles.
- Day details names the exact places.

## Backend
- `wellbeing/body-areas.ts`: 120 detailed areas added to the `pain-location` list, now version 3. The 15 earlier places are unchanged.
- `safety/safety-records.ts`: a safety rule written for a broad place (such as the chest) now also sees a detailed area inside it. The saved record is not changed.
- `vocabularies.spec.ts`: the test that bans the word "should" in lists now lets through the body part "shoulder" and "shoulders". Nothing else is exempt.

## Rules it follows
- Nothing is chosen for her: strength stays empty until she moves the slider.
- The middle of the chest is always saved as chest pain, with help shown first and the server's own safety text after saving.
- One entry for each kind of place. A plain entry from the same day with no details is completed, not doubled.
- Condition details are written only when that condition is switched on. If one step fails, the whole save is taken back and her choices stay.

## The 3D body
Made from the MakeHuman base mesh and targets (CC0), prepared by `scripts/body/bake.py` and `soften.py`. Sources and steps are in `scripts/body/README.md`.

## Found and fixed while testing
- The body did not turn to face the chosen part, so "Back" could open on the front. Fixed, with a test.
- Points showed through the clothing on the chest. Smoothed.
- Lists of places with commas in their names were confusing. Reworded.

The design canvas still has the first two.

## Limits
- The areas, maps and wording are **not clinically reviewed**.
- At most 10 places in one save.

## Checked
- Frontend: `npm test` passed (111); type check, website build and phone (static) build clean.
- Backend: full unit suite 3639 passed, 1 skipped; 7 end-to-end files, 93 passed, on `femme_test`; API description up to date.
- Built-in browser, real API, new-user test account: save, undo, complete an earlier entry, change, remove, a failed save, chest pain, over time, one symptom, migraine, endometriosis and PCOS details, back button, Day details. Everything created was removed and the conditions switched off again.
- Pregnancy test account: the pregnancy body, and that every part tried turns to face her. Nothing was saved.
- 320, 390 and 1440 wide, and night colours.
- Not checked: a real phone, finger pinch, a screen reader, the postpartum and menopause maps live.
