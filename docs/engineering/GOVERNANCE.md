# FEMME Engineering Governance

How every change to FEMME is planned, built, verified and recorded. It applies to humans and AI coding agents alike.

## 1. Milestone workflow (mandatory order)

1. **Inspect** the existing implementation, tests and docs relevant to the milestone. Never assume a blank slate.
2. **Understand dependencies.** Check the milestone's preconditions in [MILESTONE-TRACKER](../roadmap/MILESTONE-TRACKER.md) and the open decisions blocking it in [DEFERRED-DECISIONS](../roadmap/DEFERRED-DECISIONS.md).
3. **Confirm scope.** Use the requirement IDs assigned to the milestone ([COVERAGE-REPORT](../roadmap/COVERAGE-REPORT.md)). Anything outside them is out of scope.
4. **Review security and privacy** implications: data classes touched, consent purposes, scopes, audit, export/deletion impact, AI exposure. Record a short note in the task log.
5. **Implement the smallest coherent change** that delivers working end-to-end behaviour: API + persistence + authorisation + tests (+ UI where in scope).
6. **Add or update tests** at the right level: unit beside code; e2e for each HTTP behaviour; golden tests for calculations; evaluation suites for AI.
7. **Execute the relevant tests** and record exact commands, dates and results.
8. **Verify acceptance criteria** of every requirement in scope against evidence.
9. **Update traceability:** set requirement statuses and evidence in the product specs, then run `python3 docs/tools/trace.py --check`.
10. **Update risks and decisions:** [RISKS-AND-DEBT](RISKS-AND-DEBT.md) and [DECISIONS](DECISIONS.md).
11. **Update the milestone tracker** status, with an *Evidence* line.
12. **Report the actual evidence.** Report what ran, what passed, what was skipped and why.

## 2. Rules

- **No silent schema changes.** Every migration is additive or follows expand → backfill → contract, is listed in the task log, and destructive steps need an approved ADR plus a verified backup.
- **No unnecessary rewrites** and **no unrelated refactoring** inside a milestone. Open a debt item instead.
- **Never weaken tests** to get green results. A test may change only when the contract it asserts has been changed deliberately and documented (example: M0.1 calendar-date contract).
- **No invented completion status.** Status codes follow [product/README §Status codes](../product/README.md#status-codes). TS needs an executed passing run. AC needs a recorded acceptance. PV needs production evidence.
- **No undocumented architectural decisions.** Any choice that constrains future work gets an ADR. OPEN items stay in DEFERRED-DECISIONS until decided.
- **No loss of history.** ADRs are superseded, never deleted. Requirement IDs are retired, never reused. Audit and baseline documents are archived, not rewritten (corrections are allowed and noted).
- **No secrets in the repository.** `.env*` files stay ignored. Examples carry no values.
- **No unsafe handling of health data:** no health content in logs, audit metadata, job payloads, analytics or notification previews. Use test fixtures only, clearly synthetic.
- **No AI-generated medical conclusions without evidence and governance.** AI explains approved findings only (INT-035, INT-037).
- **Nothing is marked production validated without actual production validation.**
- **Git:** no commit, push, merge, rebase, force operation or deployment without the owner's explicit authorisation for that action. Never discard user changes or untracked files.

## 3. Definition of Done (per milestone)

A milestone is done when all of the following hold:

1. The standard exit gate in [MILESTONE-TRACKER](../roadmap/MILESTONE-TRACKER.md) holds.
2. Its specific exit criterion holds.
3. `trace.py --check` passes.
4. CI is green.
5. The task log in [engineering/README](README.md) records the scope, changes, contract impact, test commands and results, findings, and the next task.

## 4. Review gates

| Gate | When | Who |
|---|---|---|
| Security/privacy review note | every milestone | engineer + security owner |
| Clinical review | any medical content, rule, threshold, relationship, safety wording | qualified clinical reviewer (DD-047) |
| Legal review | consent texts, retention, cross-border data, Gate G2 | legal owner |
| Release gates G1/G2/G3 | per [MASTER-ROADMAP §2](../roadmap/MASTER-ROADMAP.md) | founders + owners above |

## 5. Documentation maintenance

| Change | Update |
|---|---|
| Requirement added/changed | product spec row → run trace tool (regenerates TRACEABILITY, SOURCE-REGISTER, COVERAGE-REPORT) |
| FEMME.md edited | run trace tool; fix any line-range drift it reports; note the new sha in the task log |
| Architecture change | architecture doc (mark [V] only when verified) + ADR |
| Migration | task log entry (name, purpose, reversibility) |
| API change | OpenAPI (from M2.6) + affected spec rows |
| Test baseline change | engineering README test-history table |
