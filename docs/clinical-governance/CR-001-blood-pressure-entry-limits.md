# CR-001 — Clinical review request: blood-pressure entry limits

| Field | Value |
|---|---|
| Status | **OPEN — awaiting a qualified clinical reviewer** |
| Raised | 2026-12-05, owner decision "Clinical review first" ([decision package §7](../engineering/OWNER-DECISION-M2.1-M2.2.md)) |
| Governance basis | [GOVERNANCE §4](../engineering/GOVERNANCE.md): clinical review is required for "any medical content, rule, threshold" |
| Reviewer | Not yet assigned. Reviewer sourcing is **DD-047** (OPEN; target M3.5) |
| Affects | ADR-051 (Proposed, split from ADR-044 on 2026-12-05); TD-54. Not M2.2 acceptance or HDF-041, after the split |
| Data at risk today | None in production. No real patient data exists (pre-Gate G2); the rules run only in development and test |

## 1. What is being reviewed

These are the input rules the API currently enforces when a patient records or corrects a blood-pressure reading. They were added during M2.2 as **data-integrity checks**. They are **not** clinical safety thresholds: hypertension and hypotension alerts are SAF-003 / PRG-021 (M12.3) and need their own obstetric review.

| # | Rule as implemented | Where |
|---|---|---|
| 1 | Both systolic and diastolic values are required in one reading; a standalone component is refused | `POST /health/measurements/blood-pressure`; standalone types refused on `POST /health/measurements` |
| 2 | Each value is a number from **1 to 400** inclusive | `backend/src/modules/measurements/dto/blood-pressure.dto.ts` (`@Min(1)`, `@Max(400)`) |
| 3 | At most **one decimal place** | same file (`maxDecimalPlaces: 1`) |
| 4 | Systolic must be **strictly greater** than diastolic (equal values are refused) | `measurements.service.ts`, `assertPlausiblePair` (create and correction) |
| 5 | Unit must be `mmHg` (no kPa) | `BLOOD_PRESSURE_UNITS = ['mmHg']` |

A refused entry returns HTTP 400 and nothing is stored. There is no "warn and accept" path today.

Legacy readings recorded before M2.2 are **not** re-validated: they are kept as entered. Readings that couldn't be paired exactly are flagged for review (TD-41).

## 2. Questions for the reviewer

1. **Range:** are 1–400 mmHg appropriate hard limits for patient-entered readings? Should systolic and diastolic have different ranges (for example a lower ceiling for diastolic)?
2. **Refuse or warn:** which values should be **refused** as impossible, and which should be **accepted with a confirmation prompt** as possible but unusual? Example: a very high reading in a hypertensive crisis must not be blocked from being recorded.
3. **Systolic vs diastolic:**
   - Is "systolic strictly greater than diastolic" correct as a hard rule?
   - Should equal values, or a very small pulse pressure, be refused, warned about or accepted?
4. **Zero or very low diastolic:** some devices or contexts may report very low diastolic values. Should these be accepted?
5. **Precision:** is one decimal place acceptable, or should values be whole numbers only?
6. **Units:** should kPa be accepted and converted? Conversion and unit standardisation belong to M2.3 (HDF-029/IDN-088).
7. **Context:** do pregnancy or postpartum readings need different entry rules? Clinical alerting stays in SAF-003.

## 3. Outcomes and follow-up

- The reviewer records approved limits, or required changes, with name, qualification and date.
- Any change becomes an ADR-051 amendment, with code and tests, under a separate authorisation.
- Until review, the current rules stay in force as **provisional** (TD-54). They are not presented as clinically approved anywhere.
