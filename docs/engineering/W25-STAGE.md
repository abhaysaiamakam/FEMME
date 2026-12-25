# W25: Thyroid

Designed, built and wired 2026-12-25 on the owner's request, in one go. **Waiting for review.** Nothing committed. No backend rule or migration changed. No milestone status changed.

Screens built: 25 of 65 (counted as in W13). It opens from Conditions.

## Built
- `components/Thyroid.jsx`, `app/thyroid.css`, `lib/thyroid.js` with tests; wired in `components/Today.jsx` and `Conditions.jsx`.
- `components/space.jsx`: the shell every condition space shares (sheets, Undo, back button, summary, print). Screens 25 and 26 use it; 22 to 24 still have their own copy.
- Her last result as the report printed it. Today: mark the tablet, energy from 1 to 5, and how she feels, each with Undo.
- The last 12 months on one line: each result beside the range on its own report, her tablets, and the days she felt tired, low, anxious or slept badly. Tapping a month lists everything in it.
- All results of each test, medicines, weight, sleep, mood, a doctor summary, help, and three "good to know" texts.
- `backend/src/cli/demo-lakshmi.ts` with four made-up reports; `demo-reports.ts` holds what Asha's and Lakshmi's scripts share, and waits when the request limit is reached.

## Rules kept (M10.5, D1 to D9)
- No "high", "low", trend or FEMME range. Results in another unit are listed, not drawn. Nothing about changing a dose. Doses are counts.
- Warning signs, biotin and pregnancy texts come from the draft pack (NHS, NICE) and are not clinically reviewed.

## Found while testing
- Fixed: two strengths of one tablet became one line in every doctor summary. They are now two, and doses are said once for both (`lib/pcos.js`).
- **Fixed later the same day, approved by the owner:** `GET /health/lifestyle/goal-progress` answered 500 for any woman with the "medication routine" goal, because `goal-progress.service.ts` counted doses by `createdAt` and a dose has `recordedAt`. A server test now covers it, and it answers 200 for Lakshmi.

## Checked
- Live as Lakshmi: tablet, energy, feelings (all undone), results, months, other tests, summary, help. At 390, 320 and 1440 wide, day and night.
- Off, empty and failed-save states were checked in the browser with stand-in answers, not on a new account.
- Not checked: a real phone, the print window, a screen reader, a pregnant account.

## Limits
- Results come only from a report. The screen for adding reports is not built, and the page says so.
