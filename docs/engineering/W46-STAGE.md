# W46 to W48: Postpartum recovery, feeding log, appointments

Designed, built and wired 2026-12-26 on the owner's request, in one go. **Waiting for review.** No milestone, requirement or rule status changed. No backend route, rule or migration changed.

## Built
- **46 Your recovery** (`components/After.jsx`, `lib/after.js` with tests): time since the birth, her bleeding day by day, a week of moods, what she noticed, the last feed and the next check. Without a birth in her records it asks for the day. After a stillbirth the page is about her only and never speaks of feeding.
- **47 Feeding log** (`components/Feeds.jsx`, `lib/feeds.js` with tests): tap a side and it keeps the time; tap the other to switch; the side used last is marked. Expressed milk and formula in ml or fl oz, never converted. Seven days on one picture, any feed can be changed, deleted and undone. The timer goes on when she leaves the screen.
- **48 Appointments** (`components/Visits.jsx`, `lib/visits.js` with tests): the next visit, the ones after it, "Did you go?" for days gone by, and earlier visits. Each visit holds her questions, what is still open from before, what her records say since the last visit, and afterwards what was said and what to do next. It can be shown large or printed.

"Prepare", "Add a visit" and "Open" on Today, Calendar, Day details, Pregnancy home and Follow-ups now open the real screen. Two Today rows about reports now open Documents.

## Safety choices
- Who to call comes first on Recovery and on the feeding log. Worry about a feed always shows guidance.
- FEMME never says that bleeding, a feed or a day is normal, enough, too much or too little.
- A medicine change she notes at a visit does not change her medicines, and the screen says so.
- The wording is **not clinically reviewed**.

## Sample data
`demo-kavya.ts`: her name, bleeding, moods, nights and notes for two visits. Priya has notes for two visits. All made up.

## Known limits
- A feed is replaced when she changes it, because the server has no change route for feeds.
- A visit's time can be changed but not taken out, for the same reason.
- FEMME does not book visits.

## Checked
As Kavya and Priya on a fresh copy: at 320, 390 and 1440 wide, light and dark; a feed timed, switched, saved, undone and deleted; a lost connection while saving; a visit added, marked, deleted; questions added, ticked and undone; Calendar to a visit and back. Web tests 352, backend unit tests 3,674.
**Not tried:** the form that asks for the day of birth, a stillbirth record, printing on paper, a screen reader, the Android app.
