-- H3 stage A (frozen plan 2026-12-20): appointments, baby movement sessions, contractions, and checklist / birth-plan lines. Additive: four tables
-- and three enums. Owner only. Every table keeps provenance and revisions like the other health records.

BEGIN;

CREATE TYPE "AppointmentKind" AS ENUM ('ANTENATAL', 'POSTPARTUM', 'OTHER');
CREATE TYPE "AppointmentStatus" AS ENUM ('PLANNED', 'ATTENDED', 'CANCELLED');
CREATE TYPE "PlanItemKind" AS ENUM ('CHECKLIST', 'BIRTH_PLAN');

CREATE TABLE "Appointment" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pregnancyId" TEXT,
  "kind" "AppointmentKind" NOT NULL,
  "status" "AppointmentStatus" NOT NULL DEFAULT 'PLANNED',
  "title" VARCHAR(120) NOT NULL,
  "day" DATE NOT NULL,
  "startTime" VARCHAR(5),
  "place" VARCHAR(160),
  "clinicianName" VARCHAR(120),
  "note" VARCHAR(500),
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Appointment_day_from_1900" CHECK ("day" >= DATE '1900-01-01'),
  CONSTRAINT "Appointment_title_not_blank" CHECK (length(btrim("title")) > 0),
  CONSTRAINT "Appointment_startTime_valid" CHECK ("startTime" IS NULL OR "startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
ALTER TABLE "Appointment"
  ADD CONSTRAINT "Appointment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Appointment_pregnancyId_userId_fkey" FOREIGN KEY ("pregnancyId", "userId") REFERENCES "Pregnancy"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Appointment_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE INDEX "Appointment_userId_day_idx" ON "Appointment"("userId", "day");
CREATE INDEX "Appointment_pregnancyId_day_idx" ON "Appointment"("pregnancyId", "day");

-- Whose it is, and in which pregnancy, never changes.
CREATE FUNCTION "femme_appointment_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."pregnancyId" IS DISTINCT FROM OLD."pregnancyId" THEN
    RAISE EXCEPTION 'A Appointment keeps its owner and its pregnancy' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Appointment_fixed" BEFORE UPDATE ON "Appointment" FOR EACH ROW EXECUTE FUNCTION "femme_appointment_fixed"();
CREATE TRIGGER "Appointment_provenance_guard" BEFORE INSERT OR UPDATE ON "Appointment" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "Appointment_revision_capture" BEFORE UPDATE ON "Appointment" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "Appointment_revision_cleanup" AFTER DELETE ON "Appointment" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

CREATE TABLE "MovementSession" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pregnancyId" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "endedAt" TIMESTAMP(3),
  "movements" INTEGER NOT NULL DEFAULT 0,
  "worried" BOOLEAN NOT NULL DEFAULT false,
  "note" VARCHAR(300),
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MovementSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MovementSession_order" CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt"),
  CONSTRAINT "MovementSession_movements_range" CHECK ("movements" BETWEEN 0 AND 1000)
);
ALTER TABLE "MovementSession"
  ADD CONSTRAINT "MovementSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MovementSession_pregnancyId_userId_fkey" FOREIGN KEY ("pregnancyId", "userId") REFERENCES "Pregnancy"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MovementSession_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE INDEX "MovementSession_pregnancyId_startedAt_idx" ON "MovementSession"("pregnancyId", "startedAt");

-- Whose it is, and in which pregnancy, never changes.
CREATE FUNCTION "femme_movementsession_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."pregnancyId" IS DISTINCT FROM OLD."pregnancyId" THEN
    RAISE EXCEPTION 'A MovementSession keeps its owner and its pregnancy' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "MovementSession_fixed" BEFORE UPDATE ON "MovementSession" FOR EACH ROW EXECUTE FUNCTION "femme_movementsession_fixed"();
CREATE TRIGGER "MovementSession_provenance_guard" BEFORE INSERT OR UPDATE ON "MovementSession" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();

CREATE TABLE "Contraction" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pregnancyId" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "endedAt" TIMESTAMP(3),
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Contraction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Contraction_order" CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt")
);
ALTER TABLE "Contraction"
  ADD CONSTRAINT "Contraction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Contraction_pregnancyId_userId_fkey" FOREIGN KEY ("pregnancyId", "userId") REFERENCES "Pregnancy"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "Contraction_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE INDEX "Contraction_pregnancyId_startedAt_idx" ON "Contraction"("pregnancyId", "startedAt");

-- Whose it is, and in which pregnancy, never changes.
CREATE FUNCTION "femme_contraction_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."pregnancyId" IS DISTINCT FROM OLD."pregnancyId" THEN
    RAISE EXCEPTION 'A Contraction keeps its owner and its pregnancy' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Contraction_fixed" BEFORE UPDATE ON "Contraction" FOR EACH ROW EXECUTE FUNCTION "femme_contraction_fixed"();
CREATE TRIGGER "Contraction_provenance_guard" BEFORE INSERT OR UPDATE ON "Contraction" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();

CREATE TABLE "PlanItem" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "pregnancyId" TEXT NOT NULL,
  "kind" "PlanItemKind" NOT NULL,
  "section" VARCHAR(60) NOT NULL,
  "text" VARCHAR(300) NOT NULL,
  "done" BOOLEAN NOT NULL DEFAULT false,
  "position" INTEGER NOT NULL DEFAULT 0,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "lastCorrectedAt" TIMESTAMP(3),
  "revisionBaselineLegacy" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PlanItem_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PlanItem_text_not_blank" CHECK (length(btrim("text")) > 0),
  CONSTRAINT "PlanItem_section_not_blank" CHECK (length(btrim("section")) > 0),
  CONSTRAINT "PlanItem_position_range" CHECK ("position" BETWEEN 0 AND 1000)
);
ALTER TABLE "PlanItem"
  ADD CONSTRAINT "PlanItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PlanItem_pregnancyId_userId_fkey" FOREIGN KEY ("pregnancyId", "userId") REFERENCES "Pregnancy"("id", "userId") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "PlanItem_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE INDEX "PlanItem_pregnancyId_kind_position_idx" ON "PlanItem"("pregnancyId", "kind", "position");

-- Whose it is, and in which pregnancy, never changes.
CREATE FUNCTION "femme_planitem_fixed"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."userId" <> OLD."userId" OR NEW."pregnancyId" IS DISTINCT FROM OLD."pregnancyId" THEN
    RAISE EXCEPTION 'A PlanItem keeps its owner and its pregnancy' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "PlanItem_fixed" BEFORE UPDATE ON "PlanItem" FOR EACH ROW EXECUTE FUNCTION "femme_planitem_fixed"();
CREATE TRIGGER "PlanItem_provenance_guard" BEFORE INSERT OR UPDATE ON "PlanItem" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "PlanItem_revision_capture" BEFORE UPDATE ON "PlanItem" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_capture"();
CREATE TRIGGER "PlanItem_revision_cleanup" AFTER DELETE ON "PlanItem" FOR EACH ROW EXECUTE FUNCTION "femme_record_revision_cleanup"();

COMMIT;
