# H1 stages: lifestyle domains and fourteen more relationships (M11.7)

Plan: [H1-H2-PLAN](H1-H2-PLAN.md), approved 2026-12-20 with the owner's amendment (more relationships, no thin-data woman). Decision: ADR-117. Status: built and tested; **M11.7 is Tested, not Accepted: the owner accepts**.

| Stage | What was built |
|---|---|
| A | Consent purpose `LIFESTYLE_INSIGHTS`, access purpose, data-use policy `usesAllowedFor` (finding generation only), placeholder policy migration (DRAFT, not legally reviewed) |
| B | Domains `sleep`, `activity`, `wellbeing-check-ins` in the cross-condition data layer by explicit columns; time alignment, normalisation, whole-number thresholds in relationship inputs (`sleep__lt360`); AI category registry keeps them out of the AI; wellbeing privacy table marks them as finding inputs |
| C | `H1-DRAFT-RELATIONSHIPS.json` (14 drafts, existing real sources only, none invented); the demonstration loader now approves 24 relationships (33 rules) |

## Proof
- Unit: `lifestyle-domains` (10), `h1-draft-relationships` (14 and metadata), updated registry tests; cross-condition 433 tests passed. E2E: `lifestyle-insights` (4), `cross-condition-extraction`, `demo-foundation` (20), and `demo-women` (H2) where the engine produced results for the new relationships.
- Five safeguard removals, all caught: lifestyle consent not checked (unit and e2e), cross-condition purpose allowed on lifestyle, threshold ignored, `note` column read.
- AI release gate: the whole evaluation met every threshold; the baseline was accepted by the gate's own procedure after the registry edit.

## Known limits
- Withdrawing the choice leaves earlier findings visible to her (DD-055 open).
- Some drafts have no published source; their rationale says so. Draft content, not clinically reviewed.
