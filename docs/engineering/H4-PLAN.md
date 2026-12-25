# H4 plan: appointments, visit preparation and wellness (M9.6, M17.3)

Status: **stages A and B built and committed (`fac029f`); stages C and D started and built 2026-12-21 on the owner's instruction "Accept, fix if anything, Start C and D in one continuous cycle"**, with the plan's decisions taken as recommended. Backend only; no screens. The owner's "Start C and D" is read as the go-ahead for both M8.4 stages (the M8.4 plan asks to stop between them). **M3.5 is audited and deferred, not built** (see H4-STAGES).

## Scope of A and B
| Stage | Builds |
|---|---|
| A. Appointments and visit preparation (M9.6) | Her notes on a visit (questions, what was said, follow-ups, medicine changes she was told of); a preparation brief of her own records since her last attended visit; reminders for a visit taken from the real appointment record instead of only from health events |
| B. Wellness content (M17.3) | 42 short demonstration items: breathing, meditation, relaxation, sleep, mental wellbeing, eating and movement by cycle phase, PCOS, pregnancy, postpartum, perimenopause |

## Decisions taken as recommended
1. Notes are her words only; nothing is checked, summarised or acted on, and a noted medicine change never changes her medicines.
2. The brief reads records she already keeps and copies nothing; it judges nothing; cycle, check-ins and journal are not read.
3. **The accepted M14.4 appointments provider is changed** to read the appointment record (new support type `APPOINTMENT`; the earlier health-event path stays). The item carries only the date.
4. Wellness content is demonstration content approved only in the demonstration database; no calorie, weight or portion targets (DD-037 stays open); no phone numbers are written, mental items point to the help listings for her region.
5. Cycle phase items say the phase is an estimate from her own records.
