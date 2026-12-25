# W8: Follow-ups and check-ins

Built 2026-12-25 on the owner's "Build it", from the design row on the canvas. **Waiting for review.** Nothing committed. No backend, API or database change. No milestone status changed.

Screens built: 9 of 65 (screen 8). It opens from Today and lies over it.

## Built
- `components/FollowUps.jsx`, `app/followups.css`, `lib/followups.js` (pure) with `lib/followups.test.js` (8 tests). Today has a row that opens it, which says "Your check-in is ready" and moves to the top when one is waiting.
- `guidance()` in `components/parts.jsx`: the one place that fetches the approved words of a matched safety rule. Day details now uses it too.
- Check-ins (`/check-in-schedules`, `/check-in-occurrences`): set, change, switch on and off, remove; answer, put off (twice at most), skip. A feeling is answered with the five faces and can be changed, with a few words added. Sleep, water, symptoms, cycle and her conditions open Quick log at that part, and saving there answers the check-in.
- What FEMME noticed (`/proactive/today`): one item at a time, the record it is about, "Why this?", "Next week" with Undo, "Not for me" with a reason.
- How much FEMME points out (`/proactive/settings`, the server's own four presets), "Look at my records now" (`/proactive/look`) and "Why so little?" (`/proactive/why`).
- Her last seven days of moods. An empty day is a dashed circle. There are no streaks or scores.

## Rules it follows
- **A low mood given through a check-in now reaches the safety rules.** The check-in answer address does not run them by itself, so the answer is saved once more through `PATCH /health/check-ins/:id`, which does. The approved words are shown before anything else.
- An unanswered check-in is asked about for 24 hours, then let go. A switched-off check-in asks nothing.
- Pointing out stays off until she chooses it, and FEMME looks only where she gave permission. **Most of it needs one permission that no other screen asks for** (`PERSONAL_HEALTH_MANAGEMENT`), so this screen asks for it in plain words, with the full text to read and "Not now". Without it the screen says FEMME can't look, never that it found nothing.
- Cycle check-ins are not offered during pregnancy, after a birth or in menopause.
- "For medicines, set an alarm you trust" stays on the screen.

## Different from the design
- Answering, skipping and "Not for me" cannot be undone on the server, so no Undo is offered there. A feeling can still be changed.
- What a check-in is about cannot be changed later, only its days and time. Removing one asks twice, because its history goes with it.
- Buttons that lead to screens still to come (articles, medicines, documents, summaries, FEMME AI) say they are not built yet.

## Known limits
- The safety rules run on the second save. If that save fails she is asked to tap how she feels again, and the same face then completes it. Running the rules inside the answer address would be a backend change for the owner to decide.
- The permission's stored text is a placeholder, not legally reviewed, and speaks of keeping her records, not of FEMME looking at them to point things out. The reviewed text should say so. Taking a permission back belongs to screen 52.
- Undo after "It has stopped" brings the entry back as it was, but FEMME does not ask about it again straight away.

## Checked
- `npm test` 64 passed; type check, website build and phone (static) build clean.
- Built-in browser, real API, demonstration accounts. New user: check-ins delivered by the server, put off, answered, face changed, words added, sleep answered through Quick log, edited, switched off, removed; permission given, an open headache found, stopped and undone. After birth: the back-ache follow-up, reason, next week and undo, and the approved safety words after a low mood, also when the second save failed once. Menopause and cycle with PCOS: the choices offered.
- No connection while opening and saving, back button, Escape, focus return; 320, 390 and 1440 wide; night colours.
- Test entries were removed afterwards. The new user's history keeps the permission given and withdrawn, and a few unread notifications.
- Not checked: a real phone, a screen reader, a notification arriving on a phone, the pregnancy account, "Not for me" sent to the server, "Skip this one", and "Everything" as the amount.
