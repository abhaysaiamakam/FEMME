# Commit plan for the uncommitted work (draft)

Status: **superseded 2026-12-08.** The owner asked to commit everything ("ok commit everything"); the work had grown past this draft and was committed as three commits (intelligence and contracts; backend; documents), listed in the [task log](README.md). The draft below is kept as written.

Branch `feat/m0.4-m2.2-foundation`, last commit `1712c86` (2026-12-06). Uncommitted: **419 files** (87 modified, the rest new), covering M3.3, M7.1, M7.2, M7.3, M2.3 and M2.8 and their records. No uncommitted file name looks like an environment file or key, and the last gitleaks run over these files found nothing.

## 1. Proposed commits (in this order)
| # | Commit | Contents | Files |
|---|---|---|---|
| 1 | `feat: reproductive intelligence service (M7.2, M7.3)` | `intelligence/`, `contracts/` | 146 |
| 2 | `feat: rule registry, findings store, reproductive analyses, cycle analytics and calendar (M3.3, M7.1–M7.3)` | the six `20261206…` migrations and rollbacks (13:00 to 18:00); modules `findings`, `outbox`, `reproductive-analysis`, `cycle-*`, `governance`, `staff`, `consent`, `access-control`; their tests; **plus its part of the 6 shared files** | 108 + shared |
| 3 | `feat: units, vocabularies, structured dosage, partial dates and NUL refusal (M2.3, M2.8)` | the six `20261207…` migrations and rollbacks; `units`, `vocabularies`, the health-record modules, `security/nul-refusal`; their tests; **plus the rest of the shared files** | 99 + shared |
| 4 | `docs: M3.3 to M2.8 plans, results, decisions, risks and traceability` | everything under `docs/` except `docs/api/` | 59 + this file |

**Shared files (split between commits 2 and 3):** `backend/prisma/schema.prisma`, `backend/src/app.module.ts`, `backend/src/modules/health-records/__tests__/health-record-registry.spec.ts`, `backend/src/modules/health-records/health-record-registry.ts`, `docs/api/openapi-staff.json`, `docs/api/openapi.json`.
**Left out:** `CLAUDE.md` (untracked, as decided at the last split).

Commit messages will state the status truthfully: M7.2, M7.3, M2.3 and M2.8 are **Accepted**; **M3.3 and M7.1 are only Tested** (not accepted), and M2.7 is a plan that is not approved. Committing changes no status.

## 2. Why not one commit per milestone
- M2.3 and M2.8 changed the same services, one after the other, and the state between them was not saved. Rebuilding it by hand would create a version that never ran.
- The same is true between M3.3, M7.1, M7.2 and M7.3.
- The one boundary that can be rebuilt mechanically is between the intelligence work (commit 2) and the data-standards work (commit 3): they overlap only in the 6 shared files.

## 3. How it would be executed and proved
1. Record the code-tree fingerprint and a copy of the file list.
2. Build the commits in a **temporary worktree**; the working directory is not touched.
3. **Verify each code commit on its own** before keeping it:
   - 1: Python tests and ruff.
   - 2: `tsc`, build, backend unit tests, a scratch database migrated to `20261206180000` with an **empty schema difference** against the rebuilt `schema.prisma`, the end-to-end suites of that scope, OpenAPI regenerated and checked at that state.
   - 3: the full verification (unit, end-to-end, Python, schema difference, OpenAPI, lint, ruff, gitleaks).
   - 4: `python3 docs/tools/trace.py --check`.
4. Prove the result: the tree after commit 4 is **byte-identical** to the working directory for every listed file, and the fingerprint equals the one recorded.
5. Move the branch to the new commits only if its head is still `1712c86` (compare-and-swap).
6. Record the commit IDs in the task log (one further small docs commit, as last time).

**Fallback:** if commit 2 cannot be made to verify on its own without changing code, merge commits 2 and 3 into one backend commit and tell you. No code is edited to make a split work.

## 4. Not covered by this plan
**This repository has no remote configured** (`git remote` lists nothing). So not only the uncommitted work but the whole history exists **only on this computer**: committing protects against a bad edit or reset, not against losing the machine or the folder. Adding a remote, pushing, opening a pull request, merging or deploying each need their own approval. The CI workflow in `.github/` cannot have run on this work.

## 5. Decisions for you
| # | Question | Recommendation |
|---|---|---|
| D1 | The four commits above, with the fallback? *Alternative:* one backend commit and one docs commit (quicker, less readable history) | The four commits |
| D2 | `CLAUDE.md`: leave untracked, or commit it with the docs? | Commit it: it is the product specification the work is measured against, and it is not backed up anywhere in the repository |
| D3 | Commit on the current branch (its name is now narrower than its contents), or on a new branch from it? | Current branch, as last time |
| D4 | There is no remote. After the commits, how should the work be backed up? | Add a **private** remote that you create and push there (you give me the address; I do not create accounts or repositories). Until then, a `git bundle` file of the branch copied to another disk is a stopgap |

## Appendix: file assignment

### Commit 1 (146)
```
contracts/intelligence/cycle-analytics.request.json
contracts/intelligence/fixtures/cycle-analytics/exclusions-of-every-kind.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/exclusions-of-every-kind.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/exclusions-of-every-kind.request.json
contracts/intelligence/fixtures/cycle-analytics/leap-year-lengths.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/leap-year-lengths.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/leap-year-lengths.request.json
contracts/intelligence/fixtures/cycle-analytics/lengthening-eight.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/lengthening-eight.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/lengthening-eight.request.json
contracts/intelligence/fixtures/cycle-analytics/long-history-sixty.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/long-history-sixty.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/long-history-sixty.request.json
contracts/intelligence/fixtures/cycle-analytics/no-history.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/no-history.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/no-history.request.json
contracts/intelligence/fixtures/cycle-analytics/noisy-no-trend.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/noisy-no-trend.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/noisy-no-trend.request.json
contracts/intelligence/fixtures/cycle-analytics/overlap-and-merge.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/overlap-and-merge.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/overlap-and-merge.request.json
contracts/intelligence/fixtures/cycle-analytics/period-length-trend.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/period-length-trend.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/period-length-trend.request.json
contracts/intelligence/fixtures/cycle-analytics/pregnancy-context.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/pregnancy-context.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/pregnancy-context.request.json
contracts/intelligence/fixtures/cycle-analytics/recurring-long-cycles.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/recurring-long-cycles.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/recurring-long-cycles.request.json
contracts/intelligence/fixtures/cycle-analytics/recurring-short-cycles.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/recurring-short-cycles.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/recurring-short-cycles.request.json
contracts/intelligence/fixtures/cycle-analytics/recurring-spotting.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/recurring-spotting.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/recurring-spotting.request.json
contracts/intelligence/fixtures/cycle-analytics/shortening-eight.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/shortening-eight.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/shortening-eight.request.json
contracts/intelligence/fixtures/cycle-analytics/spotting-without-period-end.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/spotting-without-period-end.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/spotting-without-period-end.request.json
contracts/intelligence/fixtures/cycle-analytics/steady-ten-cycles.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/steady-ten-cycles.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/steady-ten-cycles.request.json
contracts/intelligence/fixtures/cycle-analytics/two-cycles.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/two-cycles.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/two-cycles.request.json
contracts/intelligence/fixtures/cycle-analytics/unlogged-period.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/unlogged-period.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/unlogged-period.request.json
contracts/intelligence/fixtures/cycle-analytics/unverified-records.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/unverified-records.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/unverified-records.request.json
contracts/intelligence/fixtures/cycle-analytics/variability-flag-exceeded.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/variability-flag-exceeded.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/variability-flag-exceeded.request.json
contracts/intelligence/fixtures/cycle-analytics/variability-flag-window-not-full.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/variability-flag-window-not-full.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/variability-flag-window-not-full.request.json
contracts/intelligence/fixtures/cycle-analytics/variability-flag-within.analytics.response.json
contracts/intelligence/fixtures/cycle-analytics/variability-flag-within.patterns.response.json
contracts/intelligence/fixtures/cycle-analytics/variability-flag-within.request.json
contracts/intelligence/fixtures/reproductive/alternating-sixteen-cycles.request.json
contracts/intelligence/fixtures/reproductive/alternating-sixteen-cycles.response.json
contracts/intelligence/fixtures/reproductive/fertility-calendar-only.request.json
contracts/intelligence/fixtures/reproductive/fertility-calendar-only.response.json
contracts/intelligence/fixtures/reproductive/fertility-ovulation-test.request.json
contracts/intelligence/fixtures/reproductive/fertility-ovulation-test.response.json
contracts/intelligence/fixtures/reproductive/fertility-pregnancy.request.json
contracts/intelligence/fixtures/reproductive/fertility-pregnancy.response.json
contracts/intelligence/fixtures/reproductive/fertility-temperature-shift.request.json
contracts/intelligence/fixtures/reproductive/fertility-temperature-shift.response.json
contracts/intelligence/fixtures/reproductive/fertility-withheld.request.json
contracts/intelligence/fixtures/reproductive/fertility-withheld.response.json
contracts/intelligence/fixtures/reproductive/hormonal-contraception.request.json
contracts/intelligence/fixtures/reproductive/hormonal-contraception.response.json
contracts/intelligence/fixtures/reproductive/lengthening-fourteen-cycles.request.json
contracts/intelligence/fixtures/reproductive/lengthening-fourteen-cycles.response.json
contracts/intelligence/fixtures/reproductive/pregnancy.request.json
contracts/intelligence/fixtures/reproductive/pregnancy.response.json
contracts/intelligence/fixtures/reproductive/steady-late-period.request.json
contracts/intelligence/fixtures/reproductive/steady-late-period.response.json
contracts/intelligence/fixtures/reproductive/steady-ten-cycles.request.json
contracts/intelligence/fixtures/reproductive/steady-ten-cycles.response.json
contracts/intelligence/fixtures/reproductive/three-cycles.request.json
contracts/intelligence/fixtures/reproductive/three-cycles.response.json
contracts/intelligence/fixtures/reproductive/too-little-history.request.json
contracts/intelligence/fixtures/reproductive/too-little-history.response.json
contracts/intelligence/fixtures/reproductive/unlogged-period.request.json
contracts/intelligence/fixtures/reproductive/unlogged-period.response.json
contracts/intelligence/fixtures/reproductive/unverified-records.request.json
contracts/intelligence/fixtures/reproductive/unverified-records.response.json
contracts/intelligence/openapi.json
contracts/intelligence/reproductive-analysis.request.json
intelligence/app/core/__init__.py
intelligence/app/core/auth.py
intelligence/app/main.py
intelligence/app/reproductive/analytics/__init__.py
intelligence/app/reproductive/analytics/api.py
intelligence/app/reproductive/analytics/contracts.py
intelligence/app/reproductive/analytics/engine.py
intelligence/app/reproductive/analytics/evaluation.py
intelligence/app/reproductive/analytics/exact_trend.py
intelligence/app/reproductive/api.py
intelligence/app/reproductive/contracts/inputs.py
intelligence/app/reproductive/contracts/outputs.py
intelligence/app/reproductive/evaluation/__init__.py
intelligence/app/reproductive/evaluation/fertility_harness.py
intelligence/app/reproductive/evaluation/fertility_simulator.py
intelligence/app/reproductive/evaluation/harness.py
intelligence/app/reproductive/evaluation/simulator.py
intelligence/app/reproductive/fertility/__init__.py
intelligence/app/reproductive/fertility/engine.py
intelligence/app/reproductive/fertility/evidence.py
intelligence/app/reproductive/prediction/backtest.py
intelligence/app/reproductive/prediction/calibration.py
intelligence/app/reproductive/prediction/engine.py
intelligence/app/reproductive/prediction/features.py
intelligence/app/reproductive/prediction/forecasters.py
intelligence/app/reproductive/prediction/fusion.py
intelligence/app/reproductive/prediction/policy.py
intelligence/tests/reproductive/builders.py
intelligence/tests/reproductive/test_analytics_engine.py
intelligence/tests/reproductive/test_analytics_evaluation_gates.py
intelligence/tests/reproductive/test_analytics_exact_trend.py
intelligence/tests/reproductive/test_calibration_backtest_fusion.py
intelligence/tests/reproductive/test_engine.py
intelligence/tests/reproductive/test_evaluation_gates.py
intelligence/tests/reproductive/test_features.py
intelligence/tests/reproductive/test_fertility_boundaries.py
intelligence/tests/reproductive/test_fertility_engine.py
intelligence/tests/reproductive/test_fertility_evaluation.py
intelligence/tests/reproductive/test_fertility_evidence.py
intelligence/tests/reproductive/test_forecasters.py
intelligence/tests/reproductive/test_prediction_boundaries.py
intelligence/tests/reproductive/test_properties.py
intelligence/tests/reproductive/test_reference_implementations.py
intelligence/tests/reproductive/test_statistical_boundaries.py
intelligence/tests/test_analytics_api.py
intelligence/tests/test_analytics_contract.py
intelligence/tests/test_backend_contract.py
intelligence/tests/test_reproductive_api.py
intelligence/tests/test_reproductive_contract.py
intelligence/tests/test_reproductive_performance.py
```

### Commit 2 (108)
```
backend/prisma/migrations/20261206130000_rule_registry/migration.sql
backend/prisma/migrations/20261206140000_findings_store/migration.sql
backend/prisma/migrations/20261206150000_cycle_prediction_projection/migration.sql
backend/prisma/migrations/20261206160000_fertility_requests/migration.sql
backend/prisma/migrations/20261206170000_cycle_insights_consent/migration.sql
backend/prisma/migrations/20261206180000_cycle_patterns_requests/migration.sql
backend/prisma/rollback/20261206130000_rule_registry.down.sql
backend/prisma/rollback/20261206140000_findings_store.down.sql
backend/prisma/rollback/20261206150000_cycle_prediction_projection.down.sql
backend/prisma/rollback/20261206160000_fertility_requests.down.sql
backend/prisma/rollback/20261206170000_cycle_insights_consent.down.sql
backend/prisma/rollback/20261206180000_cycle_patterns_requests.down.sql
backend/src/modules/access-control/constants/access-purposes.ts
backend/src/modules/consent/consent-purposes.ts
backend/src/modules/cycle-analytics/cycle-analytics.controller.ts
backend/src/modules/cycle-analytics/cycle-analytics.module.ts
backend/src/modules/cycle-analytics/cycle-analytics.service.ts
backend/src/modules/cycle-analytics/cycle-patterns.service.ts
backend/src/modules/cycle-calendar/__tests__/calendar-assembly.spec.ts
backend/src/modules/cycle-calendar/calendar-assembly.ts
backend/src/modules/cycle-calendar/cycle-calendar.controller.ts
backend/src/modules/cycle-calendar/cycle-calendar.module.ts
backend/src/modules/cycle-calendar/cycle-calendar.service.ts
backend/src/modules/cycle-predictions/__tests__/cycle-predictions.service.spec.ts
backend/src/modules/cycle-predictions/cycle-predictions.controller.ts
backend/src/modules/cycle-predictions/cycle-predictions.module.ts
backend/src/modules/cycle-predictions/cycle-predictions.service.ts
backend/src/modules/findings/__tests__/analysis-registry.spec.ts
backend/src/modules/findings/__tests__/canonical-json.spec.ts
backend/src/modules/findings/__tests__/input-hash.spec.ts
backend/src/modules/findings/__tests__/internal-guards.spec.ts
backend/src/modules/findings/__tests__/no-ai-dependency.spec.ts
backend/src/modules/findings/analysis-definition.ts
backend/src/modules/findings/analysis-recalculation.processor.ts
backend/src/modules/findings/analysis-registry.ts
backend/src/modules/findings/analysis-request.service.ts
backend/src/modules/findings/canonical-json.ts
backend/src/modules/findings/finding-input-reader.ts
backend/src/modules/findings/finding-writer.service.ts
backend/src/modules/findings/findings-api.service.ts
backend/src/modules/findings/findings-compute.service.ts
backend/src/modules/findings/findings-data-rights.service.ts
backend/src/modules/findings/findings-read.service.ts
backend/src/modules/findings/findings.constants.ts
backend/src/modules/findings/findings.controller.ts
backend/src/modules/findings/findings.dto.ts
backend/src/modules/findings/findings.module.ts
backend/src/modules/findings/input-hash.ts
backend/src/modules/findings/intelligence-metrics.service.ts
backend/src/modules/findings/output-validation.ts
backend/src/modules/findings/recalculation.publisher.ts
backend/src/modules/findings/recalculation.service.ts
backend/src/modules/findings/staff-intelligence.controller.ts
backend/src/modules/governance/__tests__/governed-lists.spec.ts
backend/src/modules/governance/governance-errors.ts
backend/src/modules/governance/governance.module.ts
backend/src/modules/governance/rules/__tests__/rule-reference.spec.ts
backend/src/modules/governance/rules/__tests__/rules.spec.ts
backend/src/modules/governance/rules/rule-admin.service.ts
backend/src/modules/governance/rules/rule-dependencies.ts
backend/src/modules/governance/rules/rule-kinds.ts
backend/src/modules/governance/rules/rule-parameters.ts
backend/src/modules/governance/rules/rule-reference.ts
backend/src/modules/governance/rules/rule-registry.service.ts
backend/src/modules/governance/rules/rule-usage.service.ts
backend/src/modules/governance/rules/rules.controller.ts
backend/src/modules/governance/rules/rules.dto.ts
backend/src/modules/outbox/__tests__/outbox.service.spec.ts
backend/src/modules/outbox/outbox-publisher.registry.ts
backend/src/modules/outbox/outbox-relay.service.ts
backend/src/modules/outbox/outbox.constants.ts
backend/src/modules/outbox/outbox.module.ts
backend/src/modules/outbox/outbox.service.ts
backend/src/modules/reproductive-analysis/__tests__/analytics.spec.ts
backend/src/modules/reproductive-analysis/__tests__/circuit-breaker.spec.ts
backend/src/modules/reproductive-analysis/__tests__/cycle-prediction.analysis.spec.ts
backend/src/modules/reproductive-analysis/__tests__/fertility.spec.ts
backend/src/modules/reproductive-analysis/__tests__/intelligence-client.spec.ts
backend/src/modules/reproductive-analysis/__tests__/reproductive-request-response.spec.ts
backend/src/modules/reproductive-analysis/__tests__/validation-helpers.spec.ts
backend/src/modules/reproductive-analysis/analytics-request.ts
backend/src/modules/reproductive-analysis/analytics-response.ts
backend/src/modules/reproductive-analysis/circuit-breaker.ts
backend/src/modules/reproductive-analysis/cycle-patterns.analysis.ts
backend/src/modules/reproductive-analysis/cycle-prediction.analysis.ts
backend/src/modules/reproductive-analysis/fertility-estimate.analysis.ts
backend/src/modules/reproductive-analysis/fertility-parameters.ts
backend/src/modules/reproductive-analysis/fertility-request.ts
backend/src/modules/reproductive-analysis/fertility-response.ts
backend/src/modules/reproductive-analysis/intelligence-client.ts
backend/src/modules/reproductive-analysis/reproductive-analysis.module.ts
backend/src/modules/reproductive-analysis/reproductive-request.ts
backend/src/modules/reproductive-analysis/reproductive-response.ts
backend/src/modules/reproductive-analysis/validation-helpers.ts
backend/src/modules/staff/__tests__/staff-permissions.spec.ts
backend/src/modules/staff/staff-permissions.ts
backend/test/consent-bootstrap.e2e-spec.ts
backend/test/cycle-analytics-throttle.e2e-spec.ts
backend/test/cycle-analytics.e2e-spec.ts
backend/test/cycle-calendar.e2e-spec.ts
backend/test/fertility.e2e-spec.ts
backend/test/findings-api.e2e-spec.ts
backend/test/findings-store-migration.e2e-spec.ts
backend/test/findings.e2e-spec.ts
backend/test/helpers/staff-cleanup.ts
backend/test/reproductive-analysis.e2e-spec.ts
backend/test/rule-registry-migration.e2e-spec.ts
backend/test/rules.e2e-spec.ts
```

### Shared by 2 and 3 (6)
```
backend/prisma/schema.prisma
backend/src/app.module.ts
backend/src/modules/health-records/__tests__/health-record-registry.spec.ts
backend/src/modules/health-records/health-record-registry.ts
docs/api/openapi-staff.json
docs/api/openapi.json
```

### Commit 3 (99)
```
backend/prisma/migrations/20261207100000_unit_codes/migration.sql
backend/prisma/migrations/20261207110000_term_coding/migration.sql
backend/prisma/migrations/20261207120000_structured_dosage/migration.sql
backend/prisma/migrations/20261207130000_partial_dates_records/migration.sql
backend/prisma/migrations/20261207140000_partial_dates_symptoms_reactions/migration.sql
backend/prisma/migrations/20261207150000_partial_dates_measurements/migration.sql
backend/prisma/rollback/20261207100000_unit_codes.down.sql
backend/prisma/rollback/20261207110000_term_coding.down.sql
backend/prisma/rollback/20261207120000_structured_dosage.down.sql
backend/prisma/rollback/20261207130000_partial_dates_records.down.sql
backend/prisma/rollback/20261207140000_partial_dates_symptoms_reactions.down.sql
backend/prisma/rollback/20261207150000_partial_dates_measurements.down.sql
backend/src/configure-app.ts
backend/src/modules/health-records/__tests__/date-registry.spec.ts
backend/src/modules/health-records/__tests__/record-dates-m28.spec.ts
backend/src/modules/health-records/date-registry.ts
backend/src/modules/health-records/record-dates.ts
backend/src/modules/health-timeline/health-timeline.query.ts
backend/src/modules/laboratory-results/dto/update-laboratory-result.dto.ts
backend/src/modules/laboratory-results/laboratory-results.service.ts
backend/src/modules/measurements/__tests__/measurements.service.spec.ts
backend/src/modules/measurements/dto/blood-pressure.dto.ts
backend/src/modules/measurements/dto/create-measurement.dto.ts
backend/src/modules/measurements/dto/update-measurement.dto.ts
backend/src/modules/measurements/measurements.service.ts
backend/src/modules/medical-conditions/__tests__/medical-conditions.service.spec.ts
backend/src/modules/medical-conditions/dto/create-medical-condition.dto.ts
backend/src/modules/medical-conditions/dto/update-medical-condition.dto.ts
backend/src/modules/medical-conditions/medical-conditions.service.ts
backend/src/modules/medical-documents/dto/create-medical-document.dto.ts
backend/src/modules/medical-documents/medical-documents.service.ts
backend/src/modules/medications/__tests__/dose-coding.spec.ts
backend/src/modules/medications/__tests__/medication-reactions.service.spec.ts
backend/src/modules/medications/__tests__/medications.service.spec.ts
backend/src/modules/medications/dose-coding.ts
backend/src/modules/medications/dto/create-medication-dose.dto.ts
backend/src/modules/medications/dto/create-medication-reaction.dto.ts
backend/src/modules/medications/dto/create-medication.dto.ts
backend/src/modules/medications/dto/update-medication-dose.dto.ts
backend/src/modules/medications/dto/update-medication-reaction.dto.ts
backend/src/modules/medications/dto/update-medication.dto.ts
backend/src/modules/medications/medication-doses.service.ts
backend/src/modules/medications/medication-reactions.service.ts
backend/src/modules/medications/medications.service.ts
backend/src/modules/reproductive-observations/dto/create-reproductive-observation.dto.ts
backend/src/modules/reproductive-observations/dto/update-reproductive-observation.dto.ts
backend/src/modules/reproductive-observations/reproductive-observation.validator.ts
backend/src/modules/reproductive-observations/reproductive-observations.service.ts
backend/src/modules/symptom-entries/__tests__/symptom-entries.service.spec.ts
backend/src/modules/symptom-entries/dto/create-symptom-entry.dto.ts
backend/src/modules/symptom-entries/dto/update-symptom-entry.dto.ts
backend/src/modules/symptom-entries/symptom-entries.service.ts
backend/src/modules/units/__tests__/mutation-gaps.spec.ts
backend/src/modules/units/__tests__/rational.spec.ts
backend/src/modules/units/__tests__/unit-conversion.spec.ts
backend/src/modules/units/__tests__/unit-records.spec.ts
backend/src/modules/units/dto/convert-unit.dto.ts
backend/src/modules/units/measurement-units.ts
backend/src/modules/units/rational.ts
backend/src/modules/units/unit-coding.ts
backend/src/modules/units/unit-conversion.ts
backend/src/modules/units/unit-display.ts
backend/src/modules/units/unit-preferences.ts
backend/src/modules/units/unit-registry.ts
backend/src/modules/units/units.controller.ts
backend/src/modules/units/units.module.ts
backend/src/modules/vocabularies/__tests__/term-coding.spec.ts
backend/src/modules/vocabularies/__tests__/vocabularies.spec.ts
backend/src/modules/vocabularies/dto/search-vocabulary.dto.ts
backend/src/modules/vocabularies/term-coding.ts
backend/src/modules/vocabularies/vocabularies.controller.ts
backend/src/modules/vocabularies/vocabularies.module.ts
backend/src/modules/vocabularies/vocabularies.ts
backend/src/modules/vocabularies/vocabulary-registry.ts
backend/src/modules/vocabularies/vocabulary.types.ts
backend/src/security/__tests__/nul-refusal.spec.ts
backend/src/security/nul-refusal.ts
backend/test/laboratory-results.e2e-spec.ts
backend/test/measurements.e2e-spec.ts
backend/test/medications.e2e-spec.ts
backend/test/nul-refusal.e2e-spec.ts
backend/test/partial-dates-gaps.e2e-spec.ts
backend/test/partial-dates-measurements-migration.e2e-spec.ts
backend/test/partial-dates-measurements.e2e-spec.ts
backend/test/partial-dates-records-migration.e2e-spec.ts
backend/test/partial-dates-records.e2e-spec.ts
backend/test/partial-dates-symptoms-migration.e2e-spec.ts
backend/test/partial-dates-symptoms.e2e-spec.ts
backend/test/reference/unit-conversions.reference.json
backend/test/reference/unit_reference.py
backend/test/reproductive-observations.e2e-spec.ts
backend/test/structured-dosage-migration.e2e-spec.ts
backend/test/structured-dosage.e2e-spec.ts
backend/test/symptom-entries.e2e-spec.ts
backend/test/term-codes-migration.e2e-spec.ts
backend/test/term-coding.e2e-spec.ts
backend/test/treatment-history.e2e-spec.ts
backend/test/unit-codes-migration.e2e-spec.ts
backend/test/unit-coding.e2e-spec.ts
```

### Commit 4 (59)
```
docs/engineering/ACCEPTANCE-REVIEW-M3.3.md
docs/engineering/DD-022-OPTIONS.md
docs/engineering/DECISIONS.md
docs/engineering/M1.6-RESULTS.md
docs/engineering/M2.3-PLAN.md
docs/engineering/M2.3-STAGE-A.md
docs/engineering/M2.3-STAGE-B.md
docs/engineering/M2.3-STAGE-C.md
docs/engineering/M2.3-STAGE-D.md
docs/engineering/M2.3-STAGE-E.md
docs/engineering/M2.7-PLAN.md
docs/engineering/M2.8-PLAN.md
docs/engineering/M2.8-STAGE-A.md
docs/engineering/M2.8-STAGE-B.md
docs/engineering/M2.8-STAGE-C.md
docs/engineering/M2.8-STAGE-D.md
docs/engineering/M2.8-STAGE-E.md
docs/engineering/M3.3-PLAN.md
docs/engineering/M3.3-RESULTS.md
docs/engineering/M7.1-PLAN.md
docs/engineering/M7.1-STAGE-A.md
docs/engineering/M7.1-STAGE-B.md
docs/engineering/M7.1-STAGE-C.md
docs/engineering/M7.1-STAGE-D.md
docs/engineering/M7.2-PLAN.md
docs/engineering/M7.2-STAGE-A.md
docs/engineering/M7.2-STAGE-B.md
docs/engineering/M7.2-STAGE-C.md
docs/engineering/M7.2-STAGE-D.md
docs/engineering/M7.2-STAGE-E.md
docs/engineering/M7.3-PLAN.md
docs/engineering/M7.3-STAGE-A.md
docs/engineering/M7.3-STAGE-B.md
docs/engineering/M7.3-STAGE-C.md
docs/engineering/M7.3-STAGE-D.md
docs/engineering/M7.3-STAGE-E.md
docs/engineering/OWNER-DECISION-M2.3.md
docs/engineering/OWNER-DECISION-M2.8.md
docs/engineering/OWNER-DECISION-M7.2.md
docs/engineering/OWNER-DECISION-M7.3.md
docs/engineering/README.md
docs/engineering/RISKS-AND-DEBT.md
docs/engineering/TRACEABILITY.md
docs/product/00-foundation.md
docs/product/01-identity-account.md
docs/product/03-reproductive-fertility.md
docs/product/06-health-data-foundation.md
docs/product/08-medications.md
docs/product/10-intelligence.md
docs/product/12-pahe-proactive.md
docs/product/17-safety-governance-admin.md
docs/product/18-security-privacy-operations.md
docs/product/SOURCE-REGISTER.md
docs/roadmap/BACKEND-INTELLIGENCE-AI-PLAN.md
docs/roadmap/COVERAGE-AUDIT-2026-12-06.md
docs/roadmap/COVERAGE-REPORT.md
docs/roadmap/DEFERRED-DECISIONS.md
docs/roadmap/MILESTONE-TRACKER.md
docs/roadmap/USER-APP-FIRST-PLAN.md
```

### Left out (1)
```
CLAUDE.md
```
