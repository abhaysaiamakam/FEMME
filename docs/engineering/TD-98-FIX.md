# TD-98: first correction of an old record did not mark findings stale

Date: 2026-12-08. Owner: "Yes, fix TD-98". Found in [M2.4 Stage C](M2.4-STAGE-C.md); it concerns accepted M7.1 work and is **not part of M2.4**. Nothing committed; applied to test databases only. The development database was not touched.

## Cause
The staleness trigger reacted only to `PRIOR_STATE` revisions. The first change of a record created before revision history writes `MIGRATION_BASELINE`, and it is the capture trigger that writes it, on a real change. **The M7.1 Stage D statement that such revisions "cannot be created outside a migration" was mistaken** (that record is left as written), and the test named for it never created one.

## Fix: migration `20261208120000_baseline_revision_stale`
- Every revision now marks the findings that used the record.
- Findings already left current this way are marked stale, with the usual recalculation event. A day of margin is allowed between the two times, so a finding calculated within a day after such a correction is also marked; the only effect is one more calculation.
- No record or revision is changed.
- Rollback restores the old rule; findings already marked stay stale.

## Tests
`baseline-revision-stale-migration.e2e-spec.ts` (4): reproduces the fault before the migration, the one-time marking, first and later corrections afterwards, rollback and re-apply. The test in `findings-store-migration.e2e-spec.ts` was renamed to what it actually checks; no assertion changed. Mutation checks: 6 faults, 5 caught at first; the sixth showed a missing case (another record of the same person), added and caught.

When your development database is migrated, any affected finding there will be marked and recalculated.
