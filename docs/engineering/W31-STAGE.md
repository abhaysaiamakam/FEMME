# W31: Lab trends

Designed, built and wired 2026-12-25 on the owner's request, in one go with W32. **Waiting for review.** No backend rule or migration changed. No milestone status changed.

It opens from Today ("Lab results"), from Documents ("See your results over time") and from the Timeline.

## Built
- `components/Labs.jsx`, `lib/labs.js` with tests, `app/labs.css`.
- One test large: her results joined by a line, with the range each report printed behind them and its two numbers on it. The band changes where a report printed another range.
- One result: its value, day, place against its own printed range, the lab's own mark, the report itself, and "Fix or remove it" (screen 30).
- Every other test below, by group, with its last value on a small ruler of its printed range.
- Results in words, in another unit or without a day are listed apart and say why they are not on the picture.
- Names FEMME does not know: she chooses the test, or keeps the name as printed.

## Rules kept
- The server decides which results share a unit; nothing is converted here.
- "Inside", "above" and "below" are about the range on that report only. No "high", "low", "better" or "worse".

## Known limits
- Undo after choosing a test leaves the result "kept as printed", because the server cannot go back to "not asked". She can still choose again.
- Linking a result to a condition exists on the server and has no button here yet.

## Checked
- Live as Asha and Lakshmi on made-up data, and empty as Meera: choosing results and tests, naming with Undo, the report, fixing, adding a report from each way in, tabs, Back, failure and Try again. At 320, 390 and 1440 wide, day and night.
- Not checked: a new account live, the phone app, a screen reader.
