-- H1 (ADR-117): the consent purpose for looking for links between her sleep, activity and wellbeing records and her other records.
-- Seeds its placeholder policy exactly as the other purposes are seeded (M1.3, ADR-033): DRAFT, not legally reviewed,
-- refused for activation in production until reviewed text is supplied as a new policy version.
-- Additive: no existing row or table changes.

BEGIN;

INSERT INTO "ConsentPolicy"
  ("id", "type", "purposeKey", "version", "title", "summary", "policyText", "status", "reviewStatus", "createdAt", "updatedAt")
VALUES
  ('cpol_placeholder_lifestyle_insights', 'AI_PROCESSING'::"ConsentType", 'LIFESTYLE_INSIGHTS', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Links between your lifestyle and your health records', 'Looking for links between your sleep, activity, stress and mood records and your other records, such as headaches or your cycle. These are observations, never diagnoses or causes. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Links between your lifestyle and your health records.\nLooking for links between your sleep, activity, stress and mood records and your other records, such as headaches or your cycle. These are observations, never diagnoses or causes.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW())
ON CONFLICT ("type", "purposeKey", "version") DO NOTHING;

COMMIT;
