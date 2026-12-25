# Owner decision: approvals for a demonstration account

**Decided by the owner on 2026-12-18**, in the message that authorised M12.2 stage A: "you can just approve everything for now (for now), and move on, because I want to create an account in our femme where I can actually demonstrate everything ... (keeping legal things aside)". Recorded here as a **clarification of the standing rule "no unapproved clinical rules"**, with the limits below. It changes no requirement, milestone, ADR or decision status.

## What it allows
In a **separate demonstration database holding only made-up data**, draft clinical content (safety rules, condition packs, relationships, the draft dating rules, search definitions) may be entered and approved under **made-up reviewer identities**, so that a demonstration account shows everything working. This is how the tests already approve synthetic rules.

## Limits that stay
1. **Demonstration database only.** Never the development database, never a database that holds a real person's data, never production.
2. **Made-up reviewer identities, named as such** (for example "Demo reviewer, not a clinician"). Nothing may name a real clinician or imply that one reviewed it.
3. **The repository does not change.** Every draft stays marked DRAFT and "not clinically reviewed" in the code, the files and the records here. No code flag is set to "reviewed". Responses keep their `reviewed: false` and "estimate" notices wherever the plans require them.
4. **Words on screen:** a demonstration should say "demonstration, not clinically reviewed". Nothing may be called clinically validated.
5. **Real approval is unchanged:** a clinician's approval, legal advice and Gate G2 are still required before any real woman uses FEMME. DD-047, R-33 and R-08 stay open.
6. **Loading the demo is a separate, authorised step.** This decision allows it; it is not done here and needs its own plan before the demo database is built.
