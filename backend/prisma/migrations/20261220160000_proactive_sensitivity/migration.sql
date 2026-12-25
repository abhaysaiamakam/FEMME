-- M14.4 stage D: an item keeps the sensitivities it carries, so the context guard can be asked again when it is re-checked (after a loss, after she stops trying).
ALTER TABLE "ProactiveObservation" ADD COLUMN "sensitivity" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ProactiveObservation" ADD CONSTRAINT "ProactiveObservation_sensitivity_known" CHECK ("sensitivity" <@ ARRAY['FERTILITY', 'PREGNANCY', 'POSTPARTUM', 'BABY', 'MOOD', 'SEXUAL_HEALTH']::TEXT[]);
