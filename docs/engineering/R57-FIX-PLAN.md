# R-57 Fix plan: the fertility estimate and contraception

**APPROVED and FROZEN** 2026-12-13 (owner: "Approve D1-D5"); planned on "Yes, plan the fix". Not edited after freezing.

## Problem (verified)
[R-57](RISKS-AND-DEBT.md): the backend sends active contraception to the fertility engine, which never reads it. With a combined pill recorded it returns an ovulation date and fertile window with no flag or limitation. No fertility parameter rule is approved, so no user receives this today. No existing fertility test uses contraception.

## Owner decisions
| # | Question | Recommendation |
|---|---|---|
| D1 | Which active methods hold the estimate back? | All seven hormonal ones: combined pill, progestogen-only pill, hormonal IUD, implant, injection, patch, vaginal ring. Some (for example a hormonal IUD) often allow ovulation; a clinician may narrow the list later. **This changes accepted M7.2 D8**, which held back only for pregnancy |
| D2 | Also hold back when she has ovulation-test or temperature readings? | Yes. One rule, no estimate while a hormonal method is active |
| D3 | After she stops one | The calendar method uses only periods that started after it ended, so bleeds while on it are not treated as natural cycles. The existing minimum number of periods then applies; no new number is invented. Her own test or temperature readings in the current cycle still count |
| D4 | Emergency contraception (sent today as "other") | Leave unchanged and record it for the clinical reviewer: how long it matters is a clinical number |
| D5 | The next-period estimate, which only flags hormonal methods | Leave unchanged; record under DD-016. This fix is the fertility estimate only |

## Change (one stage)
- **Service:** new reason `HORMONAL_CONTRACEPTION`; the fertility engine returns "not applicable" with it, as for pregnancy, with a plain limitation and no date. D3: an optional `hormonal_contraception_ended_on` in the request context. Engine version 1.1.0.
- **Backend:** accept the new reason (stored as `RULE_NOT_APPLICABLE`); send the D3 date from the fertility request only, so next-period requests stay byte-identical.
- **Contracts:** additive changes to the request schema and API document; a new fertility fixture pair; the version string in the existing fertility response fixtures changes.
- **No** database migration, no new route. Contraception changes already mark findings stale.

## Proof
A test that fails first; every method in D1 held back and copper IUD, condom, diaphragm and none not held back; an ended method and D3 boundaries; end to end with a synthetic approved rule, including an earlier estimate being replaced after she records a method; mutation checks; full verification.

## What it does not do
It does not decide DD-016 or DD-047, add clinical wording, handle breastfeeding, the months after birth or perimenopause, or cover how long ovulation takes to return after an injection. Nothing here is clinically reviewed.
