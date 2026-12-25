-- M5.7 stage A (plan D4, DOC-078): the consent to look for conditions named in her documents, apart from reading values.
-- Seeds its placeholder policy exactly as the other purposes are seeded (M1.3, ADR-033): DRAFT, not legally reviewed,
-- refused for activation in production until reviewed text is supplied as a new policy version.
-- Additive: no existing row or table changes.

BEGIN;

INSERT INTO "ConsentPolicy"
  ("id", "type", "purposeKey", "version", "title", "summary", "policyText", "status", "reviewStatus", "createdAt", "updatedAt")
VALUES
  ('cpol_placeholder_condition_mentions', 'DOCUMENT_PROCESSING'::"ConsentType", 'CONDITION_MENTIONS', '0.1-placeholder', '[PLACEHOLDER — NOT LEGALLY REVIEWED] Conditions named in your documents', 'Looking in documents you upload for a condition written there in words, so that FEMME can ask whether to add it. (Placeholder text — NOT LEGALLY REVIEWED.)', E'PLACEHOLDER CONSENT POLICY — NOT LEGALLY REVIEWED.\n\nThis text is a development placeholder. It has not been reviewed or approved by a lawyer and must not be presented as legally reviewed or production-ready consent. FEMME refuses to activate it in production; reviewed text must be supplied and approved as a new policy version first.\n\nPurpose: Conditions named in your documents.\nLooking in documents you upload for a condition written there in words, so that FEMME can ask whether to add it. Nothing is added without your answer, and nothing is worked out from results or symptoms.\n\nYou can withdraw this permission at any time in the consent centre. Withdrawal stops further processing for this purpose.', 'DRAFT', 'NOT_LEGALLY_REVIEWED', NOW(), NOW())
ON CONFLICT ("type", "purposeKey", "version") DO NOTHING;

COMMIT;
