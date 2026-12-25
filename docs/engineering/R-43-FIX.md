# R-43: database errors no longer carry written values into logs or error monitoring

Status: fixed and verified 2026-12-07 (owner: "Accept, then fix R-43"). **R-43 closed by the owner the same day** ("Yes, do both"). The limits of section 5 remain; TD-93 stays open. No commit, push, merge or deploy; development database untouched.

## 1. The defect
PostgreSQL and Prisma errors can repeat what was being written (the whole rejected row, a duplicate key, the query arguments). The log redaction worked by field name and did not cover these.

## 2. The fix
- **Logs** (`observability/database-errors.ts`, used by `redaction.ts` and `json-logger.ts`): a database error is **described from an allow-list**, never copied: its kind, codes, SQL state, constraint name, model, operation and stack frames. No message text, detail, hint, context, property or cause. This covers every caller of the logger, not only the request filter.
- **Plain text** that carries values (rejected row, duplicate key, query arguments, invalid input) is masked from that point to the end.
- **Error monitoring** reads error messages and stacks itself, so the same patterns are given to its redactor (`app.module.ts`).
- A failure to start or connect to the database holds no row data and stays readable.

## 3. Cost
The log no longer shows the database's own message, including messages written by FEMME's database rules. What failed is identified by SQL state, constraint, operation and location. Text after a masked shape in the same string is lost.

## 4. Verification
- `database-error-logging.e2e-spec.ts`: real PostgreSQL and Prisma errors (constraint, duplicate key, bad type value, bad number, validation, very long validation) through the real logger and the monitoring library's own redaction and payload code; one failing request end to end. With the fix removed, 9 of its 15 tests fail.
- `database-errors.spec.ts`: other error shapes, forged stack lines, very long messages.
- Full run 14:05 to 14:10Z: unit 1301/1301, end-to-end **1399/1399** (93 files), Python 1124, tsc, build, OpenAPI, schema diff, ruff, trace, gitleaks all exit 0. Lint reported 13 warnings (two from the new tests); fixed afterwards, lint (11, the baseline), tsc, unit, build and the new end-to-end file re-run.

## 5. Not covered
- **Not checked in production:** monitoring is off outside production, so what it receives was tested with its library code, not against the live service. Check one forced error after the first deployment.
- **Logs already written** before this fix are unchanged. Only synthetic data has been used (R-08), but any existing log files should be treated accordingly.
- **Job queue:** a background job that fails keeps the raw error message in Redis (TD-93).
- A future way of writing output that bypasses the logger would not be covered.

Code-tree fingerprint: `14f8fce5076f9d5189f2206bb377cec7c8c8da70e82df616a1446fd57d47a813`.
