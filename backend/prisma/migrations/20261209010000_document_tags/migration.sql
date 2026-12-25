-- M5.2 stage B (ADR-076, DOC-006): her filing labels for documents. Additive.

-- CreateEnum
CREATE TYPE "DocumentTagKind" AS ENUM ('CONDITION', 'LIFE_STAGE', 'PROVIDER', 'CUSTOM');

-- CreateTable
CREATE TABLE "DocumentTag" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "DocumentTagKind" NOT NULL,
    "conditionId" TEXT,
    "lifeStage" TEXT,
    "label" TEXT,
    "valueKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentTag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentTagLink" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentTagLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocumentTag_conditionId_idx" ON "DocumentTag"("conditionId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentTag_userId_kind_valueKey_key" ON "DocumentTag"("userId", "kind", "valueKey");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentTag_id_userId_key" ON "DocumentTag"("id", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentTagLink_documentId_tagId_key" ON "DocumentTagLink"("documentId", "tagId");

-- CreateIndex
CREATE INDEX "DocumentTagLink_tagId_idx" ON "DocumentTagLink"("tagId");

-- CreateIndex
CREATE INDEX "DocumentTagLink_userId_idx" ON "DocumentTagLink"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "MedicalCondition_id_userId_key" ON "MedicalCondition"("id", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "MedicalDocument_id_userId_key" ON "MedicalDocument"("id", "userId");

-- AddForeignKey
ALTER TABLE "DocumentTag" ADD CONSTRAINT "DocumentTag_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentTag" ADD CONSTRAINT "DocumentTag_conditionId_userId_fkey" FOREIGN KEY ("conditionId", "userId") REFERENCES "MedicalCondition"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentTagLink" ADD CONSTRAINT "DocumentTagLink_documentId_userId_fkey" FOREIGN KEY ("documentId", "userId") REFERENCES "MedicalDocument"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentTagLink" ADD CONSTRAINT "DocumentTagLink_tagId_userId_fkey" FOREIGN KEY ("tagId", "userId") REFERENCES "DocumentTag"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- A tag has exactly the value its kind calls for, and is compared by it.
ALTER TABLE "DocumentTag" ADD CONSTRAINT "DocumentTag_value" CHECK (
  CASE "kind"
    WHEN 'CONDITION' THEN "conditionId" IS NOT NULL AND "lifeStage" IS NULL AND "label" IS NULL AND "valueKey" = "conditionId"
    WHEN 'LIFE_STAGE' THEN "lifeStage" IS NOT NULL AND "conditionId" IS NULL AND "label" IS NULL AND "valueKey" = "lifeStage"
      AND "lifeStage" IN ('MENSTRUAL_HEALTH', 'TRYING_TO_CONCEIVE', 'PREGNANCY', 'POSTPARTUM', 'PERIMENOPAUSE', 'MENOPAUSE', 'GENERAL')
    ELSE "label" IS NOT NULL AND "conditionId" IS NULL AND "lifeStage" IS NULL
      AND char_length("label") BETWEEN 1 AND 80 AND char_length("valueKey") BETWEEN 1 AND 160
  END
);

-- A tag exists only while it is on a document, however the last link goes (her removal, the document's deletion or the
-- account's): a provider name or a label does not linger. The per-person lock is the one the application takes to add
-- a tag, so a link being added at the same moment is seen.
CREATE FUNCTION "femme_unused_tag_cleanup"() RETURNS trigger AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('document-tags:' || OLD."userId"));
  DELETE FROM "DocumentTag" t
    WHERE t."id" = OLD."tagId" AND NOT EXISTS (SELECT 1 FROM "DocumentTagLink" l WHERE l."tagId" = OLD."tagId");
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "DocumentTagLink_unused_tag"
  AFTER DELETE ON "DocumentTagLink"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "femme_unused_tag_cleanup"();
