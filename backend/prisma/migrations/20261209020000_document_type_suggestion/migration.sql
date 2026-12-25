-- M5.2 stage C (ADR-076, DOC-005): a suggested document type, kept beside the type she chose. Additive.

ALTER TABLE "MedicalDocument"
  ADD COLUMN "suggestedType" "DocumentType",
  ADD COLUMN "suggestedLevel" TEXT,
  ADD COLUMN "suggestedRules" TEXT;

-- A whole suggestion or none, of a type worth suggesting and different from the one the document has.
ALTER TABLE "MedicalDocument" ADD CONSTRAINT "MedicalDocument_suggestion" CHECK (
  ("suggestedType" IS NULL AND "suggestedLevel" IS NULL AND "suggestedRules" IS NULL)
  OR (
    "suggestedType" IS NOT NULL AND "suggestedType" <> "type" AND "suggestedType"::text <> 'OTHER'
    AND "suggestedLevel" IS NOT NULL AND "suggestedLevel" IN ('STRONG', 'WEAK')
    AND "suggestedRules" IS NOT NULL AND char_length("suggestedRules") BETWEEN 1 AND 64
  )
);
