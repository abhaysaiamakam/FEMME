-- M11.6 amendment 3 (F4): her own statement that she does not use hormonal medicines. It is a health record of hers
-- with provenance, and a finding input, so that stating or withdrawing it makes a finding out of date. No data changes.

BEGIN;

CREATE TABLE "NoHormonalMedicinesStatement" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "source" "RecordSource" NOT NULL,
  "verification" "VerificationStatus" NOT NULL,
  "inputChannel" "InputChannel" NOT NULL,
  CONSTRAINT "NoHormonalMedicinesStatement_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NoHormonalMedicinesStatement_userId_key" ON "NoHormonalMedicinesStatement"("userId");
ALTER TABLE "NoHormonalMedicinesStatement" ADD CONSTRAINT "NoHormonalMedicinesStatement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NoHormonalMedicinesStatement" ADD CONSTRAINT "NoHormonalMedicinesStatement_provenance_valid" CHECK ("femme_provenance_valid"('RECORD', "source", "verification", "inputChannel"));
CREATE TRIGGER "NoHormonalMedicinesStatement_provenance_guard" BEFORE INSERT OR UPDATE ON "NoHormonalMedicinesStatement" FOR EACH ROW EXECUTE FUNCTION "femme_provenance_guard"();
CREATE TRIGGER "NoHormonalMedicinesStatement_finding_stale" AFTER INSERT OR UPDATE OR DELETE ON "NoHormonalMedicinesStatement" FOR EACH ROW EXECUTE FUNCTION "femme_finding_stale_on_change"();

CREATE OR REPLACE FUNCTION "femme_finding_unrevisioned_tables"() RETURNS text[] AS $$
  SELECT ARRAY['MedicalDocument','ProfileSectionAssertion','PeriodsStoppedStatement','NoHormonalMedicinesStatement']::text[];
$$ LANGUAGE sql IMMUTABLE;

COMMIT;
