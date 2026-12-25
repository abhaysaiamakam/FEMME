# W21: Health history

Designed and built 2026-12-25 on the owner's request. **Waiting for review.** Nothing committed. No backend change, no database migration. No milestone status changed.

Screens built: 21 of 65 (counted as in W13). It opens from Today, beside Conditions.

## Built
- `components/History.jsx`, `app/history.css`, `lib/history.js` with tests; wired in `components/Today.jsx`.
- Allergies (the gravest first), operations and hospital stays, her family as a tree, pregnancies, birth control, first period.
- Each part can be added to, changed, removed, undone, or answered "none" or "I'd rather not say".
- Tapping an illness shows which relatives have had it. The page says this does not mean she will have it.

## Backend used (all existing)
- `/health/profile/me/{allergies,family-history,pregnancies,contraception,reproductive-history,medical-history}`, `/health/profile/me/sections/:section/assertion`, `/health/events`.

## Rules it follows
- Only what she changed is sent, with the revision she saw. An exact date is not made vaguer by an unrelated change.
- Changing how a pregnancy ended, or whether a method is still used, is sent as a correction, as the backend requires.
- "Suspected" and the birth-control method cannot be changed after saving, so those questions are not shown then.
- A current pregnancy is not changed here; it leads to Today.
- Removing a pregnancy says that everything kept for it goes too, photos included.

## Limits
- FEMME does not check medicines against allergies. The page says so.
- "None" for operations also says "no conditions" in the backend, so the button says both, and is hidden when she has a condition.
- An allergy that a test ruled out cannot be recorded here; "Not any more" can.
- Wording not clinically reviewed.

## Checked
- `npm test`: 175 passed. Type check clean. Phone and website builds succeed; the Android app file was rebuilt, not installed.
- Live on the new-user test account at 320 wide: every part, wrong answers, a failed save and retry (one record), undo, back at each step, the ways to Conditions and Calendar, a failed load.
- With made-up answers in the browser only: a full history at 390 (day and night) and 1440, and a current pregnancy.
- Fixed while testing: "Open Today" only closed the sheet; the family list could take her lower-case spelling over the usual one.
- Not checked: a real phone, a screen reader.
