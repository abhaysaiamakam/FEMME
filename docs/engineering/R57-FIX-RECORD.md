# R-57 Fix: the fertility estimate and contraception — stage record

2026-12-13 (owner: "Approve D1-D5"), under the frozen [R57-FIX-PLAN](R57-FIX-PLAN.md) (SHA-256 `5ba4ab3cc256d95c80e290ed1c50556654b73ab2e31e781d88ec715951c8953b`). Synthetic data and a synthetic rule only.

## Built
- **Service** (fertility engine 1.1.0): with any of the seven hormonal methods active it returns "not applicable", reason `HORMONAL_CONTRACEPTION`, no date (D1, D2). After one ends, the calendar uses only periods that started later, and only later temperature and test readings count (D3).
- **Backend:** the new reason is stored as `RULE_NOT_APPLICABLE`; the stop date is sent with fertility requests only. Next-period requests are unchanged.
- **Contracts:** one new request field and reason; a new fixture pair; the version string in the other fertility response fixtures.
- No migration, no new route. D4 and D5 changed nothing.

## Choices to check
1. A stop date given only as a month or year is read as its **last** possible day (never later than yesterday).
2. A stopped method with **no** stop date holds the estimate back until she adds one.
3. D3 is applied to her readings too, not only to the periods.
4. The next-period engine now takes its list of hormonal methods from the same place; no change in behaviour.

## Tests and verification
New: 14 service cases, 4 backend unit, 1 end to end with the real service (estimate, then the pill recorded, then stopped). They failed before the change. Mutation checks: 24 of 24 caught.

First full run: one unit failure. A conformance guard limits which files may name certain date columns, and two new lines did. Fixed by reading the name from the profile section's own definition; **the guard and its allow-list were not changed**.

Second full run, all green: unit 1957 (140 files), end to end 2232 of 2232 (162 files), Python 1372; type check, build, API documents, schema comparison, Ruff, secret scan clean; lint 11 (baseline); trace 0 problems; staff accounts 4. Fingerprint `3a0a3b9e497e4974093e7e7d7e0a5293bc0199a8b3e1667842e48a4c33a3b912`.

## Not covered
How long ovulation takes to return (for example after an injection), emergency contraception, breastfeeding, the months after birth, perimenopause. DD-016 and DD-047 stay open. Nothing is clinically reviewed.

## Acceptance asked
Close R-57, recording that it changes accepted M7.2 D8. No requirement status changes.
