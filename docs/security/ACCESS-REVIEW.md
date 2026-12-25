# Staff access review runbook (GOV-061, SEC-043)

Version 1, 2026-12-11, M6.1 Stage D. The mechanism was built and accepted in M1.4 (SEC-043); **performing the reviews on schedule, and the evidence that it was done, is SEC-044 in M6.3**. This runbook says how, so that M6.3 starts from a tested procedure. Rehearsed on the local stack through the real routes (e2e `staff-rbac`, `break-glass`).

## What and when
- **Every 92 days** at the latest. `GET /staff/access-reviews/status` says `overdue: true` after that, or if no review was ever recorded.
- **Also** after any change of who holds a staff role, and at once after a staff member leaves or a staff credential may have been exposed.
- **Who:** a person with the security role (the `ACCESS_REVIEW_RECORD` permission). Administrators cannot record reviews; they make the changes the review decides.

## Steps
1. **Check the state.** `GET /staff/access-reviews/status`: when the last review was, and whether the next is overdue.
2. **Take the snapshot** for the period since the last review: `GET /staff/access-reviews/snapshot?periodStart=…&periodEnd=…`. It lists **every** staff account: status, roles, last sign-in, and how many access grants they requested in the period.
3. **Decide each account**, with a short reason in `note` for anything but KEEP:
   - **KEEP**: role and status are still needed.
   - **CHANGE**: a role is no longer needed (decided as a change; the person making it is named in the note).
   - **REMOVE**: the account is no longer needed.
   - Look especially at: accounts never or long ago signed in, accounts with more than one role, anyone requesting many access grants.
4. **Review the break-glass grants** of the period: `GET /staff/access-grants/reviews/queue`, then `POST /staff/access-grants/{id}/review` for each completed grant, as the roles allow. Every grant read must have a justification that fits its patient and scope.
5. **Record the review:** `POST /staff/access-reviews` with the period and one finding per account. The server refuses a review that leaves any account out (400), takes its own snapshot at submission, stores it with its SHA-256, and the record cannot be edited or deleted (append-only trigger).
6. **Make the changes** the review decided, through the administrator routes: `POST /staff/admin/staff/{id}/roles/revoke`, `POST /staff/admin/staff/{id}/disable`. The review records the decision; it does not itself change an account.
7. **Check afterwards:** the snapshot no longer lists the removed role or account as active; `status` shows `overdue: false`.

## Known limits (SEC-044 and M6.3 decide)
- **The reviewer decides on their own account too.** The snapshot includes the reviewer, and the system does not stop them recording KEEP for themselves (finding **F-15**). Until it is enforced: a second person with the security role decides the first person's line, or an administrator countersigns in the note.
- **A CHANGE or REMOVE decision is not automatically carried out** (step 6). A later review's snapshot is what shows whether it was.
- **Nothing reminds anyone** that a review is due; `status` must be checked. Reminders belong to M6.3.
- The review covers staff accounts and roles. It does not review database, host or cloud access (DD-053, M6.5).

## Evidence of rehearsal
e2e `staff-rbac` ("access review evidence"): the review is overdue until recorded; one account left out is refused with 400; a complete review is recorded with a 64-character SHA-256; status then says not overdue; editing or deleting the record fails in the database. e2e `break-glass`: reviewing completed grants. The staff role changes in step 6 are covered by e2e `staff-rbac` ("role administration").
