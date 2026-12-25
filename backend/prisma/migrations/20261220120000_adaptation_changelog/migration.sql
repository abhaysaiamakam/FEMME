-- M14.2 (adaptive experience and stability, frozen plan 2026-12-20): who made a change to her preferences, and why.
ALTER TYPE "PreferenceChangeKind" ADD VALUE 'AUTO_APPLIED';
ALTER TABLE "PreferenceChange" ADD COLUMN "actor" VARCHAR(8) NOT NULL DEFAULT 'HER', ADD COLUMN "reason" VARCHAR(48);
ALTER TABLE "PreferenceChange" ADD CONSTRAINT "PreferenceChange_actor_known" CHECK ("actor" IN ('HER', 'ENGINE'));
ALTER TABLE "PreferenceChange" ADD CONSTRAINT "PreferenceChange_engine_has_reason" CHECK ("actor" = 'HER' OR "reason" IS NOT NULL);
