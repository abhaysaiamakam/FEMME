-- M7.3 stage C (D3): the consent purpose for pattern detection in the cycle history.
-- Seeds its placeholder policy exactly as the other purposes are seeded (M1.3, ADR-033): DRAFT, not legally reviewed,
-- refused for activation in production until reviewed text is supplied as a new policy version.
-- Additive: no existing row or table changes.

BEGIN;

INSERT INTO "ConsentPolicy"
  ("id", "type", "purposeKey", "version", "title", "summary", "policyText", "status", "reviewStatus", "createdAt", "updatedAt")
VALUES
  ('cpol_placeholder_cycle_insights', 'AI_PROCESSING'::"ConsentType", 'CYCLE_INSIGHTS', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Patterns in your cycle history', 'Noticing patterns in your own cycle records, such as cycles that are often shorter or longer than your usual, or spotting that recurs at a similar point in your cycle. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Patterns in your cycle history.\nNoticing patterns in your own cycle records, such as cycles that are often shorter or longer than your usual, or spotting that recurs at a similar point in your cycle.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW())
ON CONFLICT ("type", "purposeKey", "version") DO NOTHING;

COMMIT;
