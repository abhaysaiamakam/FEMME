# Dependents and guardians: ownership design (W0 checkpoint)

Status: **APPROVED 2026-12-07** by the owner ("Approve G1–G6"), recorded as [ADR-070](DECISIONS.md). A design only: no code, migration, requirement, milestone or ADR status changes. Dependents are **built** in M12.6 (W7); this decides the shape early so that M2.7 (data export and deletion), M9.1 (sharing) and M13.2 (AI retrieval) are not built in a way that has to be redone.

It decides no legal question. Who may be a guardian and what proves it (DD-003), and ages and how control passes to a child (DD-004), stay **OPEN** and need legal advice.

## 1. What must hold (from the requirements)
A child is the **data subject**; guardians act for them (IDN-053). A mother's queries never return her child's rows (IDN-050, IDN-082). No record changes owner when guardians change or control passes to the child (IDN-030, IDN-082). Guardian and caregiver access is scoped, consented, expiring, revocable and audited (IDN-054 to IDN-059). Recovering an account does not by itself open a dependent's records (IDN-078).

## 2. Today [V]
- Every health table (about 47 tables carry a user id) belongs to a `User`, and "owner" means that user. A `User` must have an email and a password.
- Only the owner can write; a share is read-only. The revision rule in the database requires a `PATIENT` actor to own the record.
- `AuditEvent` records the actor and the resource, **not whose data it was**. Share permissions and consent decisions record the owner, **not who decided** (today they are always the same person).

## 3. Proposed shape
### 3.1 A dependent is a subject of its own
Reuse `User` as the identity that owns health records, with a **kind**: `SELF` (an account someone signs into) or `DEPENDENT` (no email or password; cannot sign in; the database enforces both). Every health table, revision, finding rule and index then works unchanged, and the child's rows are separate by construction, because they carry the child's id.

When control passes to the child (DD-004 decides when), credentials are **added to the same identity**: nothing moves.

| Alternative | Why not |
|---|---|
| A separate subject table, with every health table repointed | A very large migration of every record for the same result |
| A `dependentId` column beside `userId` on each table | One forgotten filter would show a child's rows as the mother's: unsafe by construction |

### 3.2 Guardians
A `GuardianLink` (guardian account, dependent, relationship type, basis, evidence reference, scopes, status, expiry), changes audited. It is **not** a share: guardians can write within their scopes. Caregivers use ordinary share permissions with the dependent as owner (IDN-054).

### 3.3 Acting for someone
Every request that touches a dependent says so explicitly (the subject in the address), and access control checks the guardian link for that request. Services receive two ids, **actor** and **subject**, never one standing for both. Nothing merges two subjects in one answer. A new revision actor kind, `GUARDIAN`, records who changed what.

## 4. What later milestones must do now
| Milestone | Rule | Cost now |
|---|---|---|
| **M2.7** export and deletion | Every operation takes a **subject id** and records **who asked**; it never assumes they are the same. Her export never includes a dependent. Closing an account that is the only guardian of a dependent is **refused until that dependent is dealt with** (another guardian, export, or deletion): no silent cascade and no orphan. Consent and access evidence follows DD-056 | Small: two parameters and one refusal rule (the rule has nothing to refuse until M12.6) |
| **M2.7** (schema) | Audit events gain **the subject** whose data was touched, so that access history can be answered per subject and survives account changes | One additive column; older rows stay without it |
| **M9.1** sharing and access history | A permission keeps the subject as owner and records **who granted** it; access history is read by subject | One additive column |
| **M13.2** AI retrieval | Context is assembled for **exactly one subject** per request, with the actor's rights over that subject checked then | A rule and a test |
| Consent, from M2.7 on | A decision records the subject and **who decided** | One additive column |

## 5. Left to M12.6
The dependent kind, guardian links, the acting-for routes, the `GUARDIAN` revision actor, the database rules, re-verification after recovery, age transitions, and dependent-specific scopes. Writing services must then be taught actor and subject separately: today most pass one id for both, which is the main refactor to expect.

## 6. Risks
- `User` then means "owner of health records", not "person who signs in": code that assumes every user has an email (mail, sessions, metrics) must be audited in M12.6.
- A guardian relationship can be abused (custody disputes, coercion): evidence standard and review are DD-003, and **nothing about dependents should reach real users before it is decided**.
- Adding the audit subject late would leave a long period of history without it: that is why it belongs in M2.7.

## 7. Decisions needed
| # | Decision | Recommendation |
|---|---|---|
| G1 | A dependent is an identity of the same kind as hers, without sign-in (3.1) | Approve |
| G2 | Guardians are a separate link that can write within scopes; caregivers use shares (3.2) | Approve |
| G3 | Requests name the subject explicitly; actor and subject are separate everywhere (3.3) | Approve |
| G4 | M2.7 works by subject and actor, adds the audit subject, and refuses closing a sole guardian's account (section 4) | Approve |
| G5 | M9.1 records who granted; M13.2 assembles one subject only | Approve |
| G6 | DD-003 and DD-004 stay open; take them with legal advice before M12.6 | Approve |

Approved 2026-12-07: the W0 checkpoint is done, W0 is marked closed and the stale M1.5 tracker row is corrected to Accepted, as agreed.
