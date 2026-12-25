-- M2.3 stage D (HDF-017, HDF-029, MED-003, MED-006, MED-020): structured dosage on medications and the reported dose on a dose log.
-- Additive: one enum, eight nullable columns on "Medication", two on "MedicationDoseLog". The legacy text columns (dosage,
-- dosageUnit, frequency, route) are kept exactly as they are; from now on the server writes dosage, dosageUnit and route from
-- the structured fields and the frequency text is read-only (the schedule is the authority for how often).
-- Backfill (never destructive): a row whose dosage is a plain positive number and whose unit is a unit of the registry that
-- can measure a dose becomes STRUCTURED; every other row that has a dose text is UNMAPPED and keeps its text; a route text
-- equal to a route term (whole text, case and spacing ignored) gets its routeCode. Nothing is guessed, rewritten or deleted.
-- A schema change, not an edit of her record: revision capture is disabled inside the migration (no revision, no staleness),
-- as in M1.5. The registry and vocabulary rows below are generated from the code (UNIT_REGISTRY_VERSION 1, route v1) and a
-- test keeps them identical to it.

BEGIN;

CREATE TYPE "DoseMapping" AS ENUM ('STRUCTURED', 'UNMAPPED');

ALTER TABLE "Medication"
  ADD COLUMN "doseAmount" DECIMAL(14,6), ADD COLUMN "doseUnitCode" VARCHAR(32), ADD COLUMN "doseMapping" "DoseMapping",
  ADD COLUMN "routeCode" VARCHAR(64), ADD COLUMN "routeVersion" INTEGER,
  ADD COLUMN "formCode" VARCHAR(64), ADD COLUMN "formVersion" INTEGER,
  ADD COLUMN "reasonText" VARCHAR(500);
ALTER TABLE "MedicationDoseLog" ADD COLUMN "reportedDoseAmount" DECIMAL(14,6), ADD COLUMN "reportedDoseUnitCode" VARCHAR(32);

CREATE TEMP TABLE "_unit_code" ("code" text PRIMARY KEY, "kind" text NOT NULL) ON COMMIT DROP;
INSERT INTO "_unit_code" ("code", "kind") VALUES
    ('g', 'MASS'),
  ('kg', 'MASS'),
  ('mg', 'MASS'),
  ('ug', 'MASS'),
  ('[lb_av]', 'MASS'),
  ('m', 'LENGTH'),
  ('cm', 'LENGTH'),
  ('mm', 'LENGTH'),
  ('[in_i]', 'LENGTH'),
  ('[ft_i]', 'LENGTH'),
  ('Cel', 'TEMPERATURE'),
  ('[degF]', 'TEMPERATURE'),
  ('mm[Hg]', 'PRESSURE'),
  ('mmol/L', 'GLUCOSE_CONCENTRATION'),
  ('mg/dL', 'GLUCOSE_CONCENTRATION'),
  ('/min', 'RATE_PER_MINUTE'),
  ('s', 'TIME'),
  ('min', 'TIME'),
  ('h', 'TIME'),
  ('d', 'TIME'),
  ('wk', 'TIME'),
  ('L', 'VOLUME'),
  ('mL', 'VOLUME'),
  ('[foz_us]', 'VOLUME'),
  ('1', 'DIMENSIONLESS'),
  ('%', 'DIMENSIONLESS'),
  ('[pH]', 'PH'),
  ('[IU]', 'INTERNATIONAL_UNIT'),
  ('[arb''U]', 'ARBITRARY_UNIT'),
  ('{tablet}', 'COUNT_TABLET'),
  ('{capsule}', 'COUNT_CAPSULE'),
  ('{puff}', 'COUNT_PUFF'),
  ('{drop}', 'COUNT_DROP'),
  ('{patch}', 'COUNT_PATCH'),
  ('{step}', 'COUNT_STEP'),
  ('{score}', 'SCORE');

CREATE TEMP TABLE "_unit_spelling" ("tbl" text NOT NULL, "spelling" text NOT NULL, "code" text NOT NULL, PRIMARY KEY ("tbl", "spelling")) ON COMMIT DROP;
INSERT INTO "_unit_spelling" ("tbl", "spelling", "code") VALUES
    ('g', 'gram', 'g'),
  ('g', 'grams', 'g'),
  ('g', 'gm', 'g'),
  ('g', 'kg', 'kg'),
  ('g', 'kilogram', 'kg'),
  ('g', 'kilograms', 'kg'),
  ('g', 'kgs', 'kg'),
  ('g', 'mg', 'mg'),
  ('g', 'milligram', 'mg'),
  ('g', 'milligrams', 'mg'),
  ('g', 'ug', 'ug'),
  ('g', 'μg', 'ug'),
  ('g', 'mcg', 'ug'),
  ('g', 'microgram', 'ug'),
  ('g', 'micrograms', 'ug'),
  ('g', '[lb_av]', '[lb_av]'),
  ('g', 'lb', '[lb_av]'),
  ('g', 'lbs', '[lb_av]'),
  ('g', 'pound', '[lb_av]'),
  ('g', 'pounds', '[lb_av]'),
  ('g', 'metre', 'm'),
  ('g', 'metres', 'm'),
  ('g', 'meter', 'm'),
  ('g', 'meters', 'm'),
  ('g', 'cm', 'cm'),
  ('g', 'centimetre', 'cm'),
  ('g', 'centimetres', 'cm'),
  ('g', 'centimeter', 'cm'),
  ('g', 'centimeters', 'cm'),
  ('g', 'mm', 'mm'),
  ('g', 'millimetre', 'mm'),
  ('g', 'millimetres', 'mm'),
  ('g', 'millimeter', 'mm'),
  ('g', 'millimeters', 'mm'),
  ('g', '[in_i]', '[in_i]'),
  ('g', 'in', '[in_i]'),
  ('g', 'inch', '[in_i]'),
  ('g', 'inches', '[in_i]'),
  ('g', '[ft_i]', '[ft_i]'),
  ('g', 'ft', '[ft_i]'),
  ('g', 'foot', '[ft_i]'),
  ('g', 'feet', '[ft_i]'),
  ('g', 'cel', 'Cel'),
  ('g', '°c', 'Cel'),
  ('g', 'celsius', 'Cel'),
  ('g', 'degc', 'Cel'),
  ('g', 'deg c', 'Cel'),
  ('g', 'degrees celsius', 'Cel'),
  ('g', '[degf]', '[degF]'),
  ('g', '°f', '[degF]'),
  ('g', 'fahrenheit', '[degF]'),
  ('g', 'degf', '[degF]'),
  ('g', 'deg f', '[degF]'),
  ('g', 'degrees fahrenheit', '[degF]'),
  ('g', 'mm[hg]', 'mm[Hg]'),
  ('g', 'mmhg', 'mm[Hg]'),
  ('g', 'mm hg', 'mm[Hg]'),
  ('g', 'mmol/l', 'mmol/L'),
  ('g', 'mmoll', 'mmol/L'),
  ('g', 'mmol per l', 'mmol/L'),
  ('g', 'mg/dl', 'mg/dL'),
  ('g', 'mgdl', 'mg/dL'),
  ('g', 'mg per dl', 'mg/dL'),
  ('g', '/min', '/min'),
  ('g', 'bpm', '/min'),
  ('g', 'beats per minute', '/min'),
  ('g', 'beats/min', '/min'),
  ('g', 'per min', '/min'),
  ('g', 'sec', 's'),
  ('g', 'secs', 's'),
  ('g', 'second', 's'),
  ('g', 'seconds', 's'),
  ('g', 'min', 'min'),
  ('g', 'mins', 'min'),
  ('g', 'minute', 'min'),
  ('g', 'minutes', 'min'),
  ('g', 'hr', 'h'),
  ('g', 'hrs', 'h'),
  ('g', 'hour', 'h'),
  ('g', 'hours', 'h'),
  ('g', 'day', 'd'),
  ('g', 'days', 'd'),
  ('g', 'wk', 'wk'),
  ('g', 'week', 'wk'),
  ('g', 'weeks', 'wk'),
  ('g', 'wks', 'wk'),
  ('g', 'litre', 'L'),
  ('g', 'litres', 'L'),
  ('g', 'liter', 'L'),
  ('g', 'liters', 'L'),
  ('g', 'ml', 'mL'),
  ('g', 'millilitre', 'mL'),
  ('g', 'millilitres', 'mL'),
  ('g', 'milliliter', 'mL'),
  ('g', 'milliliters', 'mL'),
  ('g', '[foz_us]', '[foz_us]'),
  ('g', 'fl oz', '[foz_us]'),
  ('g', 'floz', '[foz_us]'),
  ('g', 'fl. oz.', '[foz_us]'),
  ('g', 'fluid ounce', '[foz_us]'),
  ('g', 'fluid ounces', '[foz_us]'),
  ('g', 'us fl oz', '[foz_us]'),
  ('g', 'ratio', '1'),
  ('g', 'unitless', '1'),
  ('g', 'dimensionless', '1'),
  ('g', 'percent', '%'),
  ('g', 'per cent', '%'),
  ('g', 'pct', '%'),
  ('g', '[ph]', '[pH]'),
  ('g', 'ph', '[pH]'),
  ('g', '[iu]', '[IU]'),
  ('g', 'iu', '[IU]'),
  ('g', 'i.u.', '[IU]'),
  ('g', 'international unit', '[IU]'),
  ('g', 'international units', '[IU]'),
  ('g', '[arb''u]', '[arb''U]'),
  ('g', 'unit', '[arb''U]'),
  ('g', 'units', '[arb''U]'),
  ('g', '{tablet}', '{tablet}'),
  ('g', 'tablet', '{tablet}'),
  ('g', 'tablets', '{tablet}'),
  ('g', 'tab', '{tablet}'),
  ('g', 'tabs', '{tablet}'),
  ('g', '{capsule}', '{capsule}'),
  ('g', 'capsule', '{capsule}'),
  ('g', 'capsules', '{capsule}'),
  ('g', 'cap', '{capsule}'),
  ('g', 'caps', '{capsule}'),
  ('g', '{puff}', '{puff}'),
  ('g', 'puff', '{puff}'),
  ('g', 'puffs', '{puff}'),
  ('g', '{drop}', '{drop}'),
  ('g', 'drop', '{drop}'),
  ('g', 'drops', '{drop}'),
  ('g', '{patch}', '{patch}'),
  ('g', 'patch', '{patch}'),
  ('g', 'patches', '{patch}'),
  ('g', '{step}', '{step}'),
  ('g', 'step', '{step}'),
  ('g', 'steps', '{step}'),
  ('g', '{score}', '{score}'),
  ('g', 'score', '{score}'),
  ('g', 'points', '{score}'),
    ('s', 'g', 'g'),
  ('s', 'gram', 'g'),
  ('s', 'grams', 'g'),
  ('s', 'gm', 'g'),
  ('s', 'kg', 'kg'),
  ('s', 'kilogram', 'kg'),
  ('s', 'kilograms', 'kg'),
  ('s', 'kgs', 'kg'),
  ('s', 'mg', 'mg'),
  ('s', 'milligram', 'mg'),
  ('s', 'milligrams', 'mg'),
  ('s', 'ug', 'ug'),
  ('s', 'μg', 'ug'),
  ('s', 'mcg', 'ug'),
  ('s', 'microgram', 'ug'),
  ('s', 'micrograms', 'ug'),
  ('s', '[lb_av]', '[lb_av]'),
  ('s', 'lb', '[lb_av]'),
  ('s', 'lbs', '[lb_av]'),
  ('s', 'pound', '[lb_av]'),
  ('s', 'pounds', '[lb_av]'),
  ('s', 'm', 'm'),
  ('s', 'metre', 'm'),
  ('s', 'metres', 'm'),
  ('s', 'meter', 'm'),
  ('s', 'meters', 'm'),
  ('s', 'cm', 'cm'),
  ('s', 'centimetre', 'cm'),
  ('s', 'centimetres', 'cm'),
  ('s', 'centimeter', 'cm'),
  ('s', 'centimeters', 'cm'),
  ('s', 'mm', 'mm'),
  ('s', 'millimetre', 'mm'),
  ('s', 'millimetres', 'mm'),
  ('s', 'millimeter', 'mm'),
  ('s', 'millimeters', 'mm'),
  ('s', '[in_i]', '[in_i]'),
  ('s', 'in', '[in_i]'),
  ('s', 'inch', '[in_i]'),
  ('s', 'inches', '[in_i]'),
  ('s', '"', '[in_i]'),
  ('s', '[ft_i]', '[ft_i]'),
  ('s', 'ft', '[ft_i]'),
  ('s', 'foot', '[ft_i]'),
  ('s', 'feet', '[ft_i]'),
  ('s', '''', '[ft_i]'),
  ('s', 'cel', 'Cel'),
  ('s', '°c', 'Cel'),
  ('s', 'celsius', 'Cel'),
  ('s', 'degc', 'Cel'),
  ('s', 'deg c', 'Cel'),
  ('s', 'degrees celsius', 'Cel'),
  ('s', '[degf]', '[degF]'),
  ('s', '°f', '[degF]'),
  ('s', 'fahrenheit', '[degF]'),
  ('s', 'degf', '[degF]'),
  ('s', 'deg f', '[degF]'),
  ('s', 'degrees fahrenheit', '[degF]'),
  ('s', 'mm[hg]', 'mm[Hg]'),
  ('s', 'mmhg', 'mm[Hg]'),
  ('s', 'mm hg', 'mm[Hg]'),
  ('s', 'mmol/l', 'mmol/L'),
  ('s', 'mmoll', 'mmol/L'),
  ('s', 'mmol per l', 'mmol/L'),
  ('s', 'mg/dl', 'mg/dL'),
  ('s', 'mgdl', 'mg/dL'),
  ('s', 'mg per dl', 'mg/dL'),
  ('s', '/min', '/min'),
  ('s', 'bpm', '/min'),
  ('s', 'beats per minute', '/min'),
  ('s', 'beats/min', '/min'),
  ('s', 'per min', '/min'),
  ('s', 's', 's'),
  ('s', 'sec', 's'),
  ('s', 'secs', 's'),
  ('s', 'second', 's'),
  ('s', 'seconds', 's'),
  ('s', 'min', 'min'),
  ('s', 'mins', 'min'),
  ('s', 'minute', 'min'),
  ('s', 'minutes', 'min'),
  ('s', 'h', 'h'),
  ('s', 'hr', 'h'),
  ('s', 'hrs', 'h'),
  ('s', 'hour', 'h'),
  ('s', 'hours', 'h'),
  ('s', 'd', 'd'),
  ('s', 'day', 'd'),
  ('s', 'days', 'd'),
  ('s', 'wk', 'wk'),
  ('s', 'week', 'wk'),
  ('s', 'weeks', 'wk'),
  ('s', 'wks', 'wk'),
  ('s', 'l', 'L'),
  ('s', 'litre', 'L'),
  ('s', 'litres', 'L'),
  ('s', 'liter', 'L'),
  ('s', 'liters', 'L'),
  ('s', 'ml', 'mL'),
  ('s', 'millilitre', 'mL'),
  ('s', 'millilitres', 'mL'),
  ('s', 'milliliter', 'mL'),
  ('s', 'milliliters', 'mL'),
  ('s', '[foz_us]', '[foz_us]'),
  ('s', 'fl oz', '[foz_us]'),
  ('s', 'floz', '[foz_us]'),
  ('s', 'fl. oz.', '[foz_us]'),
  ('s', 'fluid ounce', '[foz_us]'),
  ('s', 'fluid ounces', '[foz_us]'),
  ('s', 'us fl oz', '[foz_us]'),
  ('s', '1', '1'),
  ('s', 'ratio', '1'),
  ('s', 'unitless', '1'),
  ('s', 'dimensionless', '1'),
  ('s', '%', '%'),
  ('s', 'percent', '%'),
  ('s', 'per cent', '%'),
  ('s', 'pct', '%'),
  ('s', '[ph]', '[pH]'),
  ('s', 'ph', '[pH]'),
  ('s', '[iu]', '[IU]'),
  ('s', 'iu', '[IU]'),
  ('s', 'i.u.', '[IU]'),
  ('s', 'international unit', '[IU]'),
  ('s', 'international units', '[IU]'),
  ('s', '[arb''u]', '[arb''U]'),
  ('s', 'unit', '[arb''U]'),
  ('s', 'units', '[arb''U]'),
  ('s', '{tablet}', '{tablet}'),
  ('s', 'tablet', '{tablet}'),
  ('s', 'tablets', '{tablet}'),
  ('s', 'tab', '{tablet}'),
  ('s', 'tabs', '{tablet}'),
  ('s', '{capsule}', '{capsule}'),
  ('s', 'capsule', '{capsule}'),
  ('s', 'capsules', '{capsule}'),
  ('s', 'cap', '{capsule}'),
  ('s', 'caps', '{capsule}'),
  ('s', '{puff}', '{puff}'),
  ('s', 'puff', '{puff}'),
  ('s', 'puffs', '{puff}'),
  ('s', '{drop}', '{drop}'),
  ('s', 'drop', '{drop}'),
  ('s', 'drops', '{drop}'),
  ('s', '{patch}', '{patch}'),
  ('s', 'patch', '{patch}'),
  ('s', 'patches', '{patch}'),
  ('s', '{step}', '{step}'),
  ('s', 'step', '{step}'),
  ('s', 'steps', '{step}'),
  ('s', '{score}', '{score}'),
  ('s', 'score', '{score}'),
  ('s', 'points', '{score}');

CREATE TEMP TABLE "_route_spelling" ("spelling" text PRIMARY KEY, "code" text NOT NULL, "display" text NOT NULL, "version" integer NOT NULL) ON COMMIT DROP;
INSERT INTO "_route_spelling" ("spelling", "code", "display", "version") VALUES
  ('by mouth', 'ORAL', 'By mouth', 1),
  ('oral', 'ORAL', 'By mouth', 1),
  ('orally', 'ORAL', 'By mouth', 1),
  ('on the skin', 'TOPICAL', 'On the skin', 1),
  ('topical', 'TOPICAL', 'On the skin', 1),
  ('vaginal', 'VAGINAL', 'Vaginal', 1),
  ('vaginally', 'VAGINAL', 'Vaginal', 1),
  ('injected', 'INJECTION', 'Injected', 1),
  ('injection', 'INJECTION', 'Injected', 1),
  ('inhaled', 'INHALED', 'Inhaled', 1),
  ('inhalation', 'INHALED', 'Inhaled', 1),
  ('other', 'OTHER', 'Other', 1);

-- The registry unit a dose unit text stands for, only when it is a unit of a kind that can measure a dose (as readDoseUnit does).
CREATE FUNCTION pg_temp."femme_dose_unit"(p_unit text) RETURNS text AS $$
DECLARE
  found_code text;
  found_kind text;
  normalised text;
BEGIN
  IF p_unit IS NULL OR p_unit = '' OR length(p_unit) > 64 THEN
    RETURN NULL;
  END IF;
  SELECT c."code", c."kind" INTO found_code, found_kind FROM pg_temp."_unit_code" c WHERE c."code" = p_unit;
  IF NOT FOUND THEN
    normalised := lower(regexp_replace(btrim(normalize(p_unit, NFKC)), '\s+', ' ', 'g'));
    SELECT s."code", c."kind" INTO found_code, found_kind
      FROM pg_temp."_unit_spelling" s JOIN pg_temp."_unit_code" c ON c."code" = s."code"
     WHERE s."tbl" = 'g' AND s."spelling" = normalised;
    IF NOT FOUND THEN
      SELECT s."code", c."kind" INTO found_code, found_kind
        FROM pg_temp."_unit_spelling" s JOIN pg_temp."_unit_code" c ON c."code" = s."code"
       WHERE s."tbl" = 's' AND s."spelling" = normalised;
      IF NOT FOUND THEN
        RETURN NULL;
      END IF;
    END IF;
  END IF;
  IF found_kind IN ('MASS', 'VOLUME', 'INTERNATIONAL_UNIT', 'ARBITRARY_UNIT', 'COUNT_TABLET', 'COUNT_CAPSULE', 'COUNT_PUFF', 'COUNT_DROP', 'COUNT_PATCH') THEN
    RETURN found_code;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE "Medication" DISABLE TRIGGER "Medication_revision_capture";

UPDATE "Medication" m SET "doseAmount" = m."dosage"::numeric, "doseUnitCode" = pg_temp."femme_dose_unit"(m."dosageUnit"), "doseMapping" = 'STRUCTURED'
 WHERE m."dosage" ~ '^[0-9]{1,8}(\.[0-9]{1,6})?$' AND m."dosage" !~ '^0+(\.0+)?$'
   AND pg_temp."femme_dose_unit"(m."dosageUnit") IS NOT NULL;

UPDATE "Medication" SET "doseMapping" = 'UNMAPPED' WHERE "doseMapping" IS NULL AND ("dosage" IS NOT NULL OR "dosageUnit" IS NOT NULL);

UPDATE "Medication" m SET "routeCode" = r."code", "routeVersion" = r."version"
  FROM pg_temp."_route_spelling" r
 WHERE length(m."route") <= 200 AND r."spelling" = lower(regexp_replace(btrim(normalize(m."route", NFKC)), '\s+', ' ', 'g'));

-- deferred constraint triggers queued by the updates run now, so the table can be altered again
SET CONSTRAINTS ALL IMMEDIATE;

ALTER TABLE "Medication" ENABLE TRIGGER "Medication_revision_capture";

-- A structured dose has an amount above zero and a unit; an unmapped one keeps its text and has neither; no mapping means no dose parts.
ALTER TABLE "Medication" ADD CONSTRAINT "Medication_dose_check" CHECK (
  ("doseMapping" IS NULL AND "doseAmount" IS NULL AND "doseUnitCode" IS NULL)
  OR ("doseMapping" IS NOT NULL AND (
       ("doseMapping" = 'STRUCTURED' AND "doseAmount" IS NOT NULL AND "doseAmount" > 0 AND "doseUnitCode" IS NOT NULL)
       OR ("doseMapping" = 'UNMAPPED' AND "doseAmount" IS NULL AND "doseUnitCode" IS NULL AND ("dosage" IS NOT NULL OR "dosageUnit" IS NOT NULL)))));
-- A code and the vocabulary version it was recorded under go together.
ALTER TABLE "Medication" ADD CONSTRAINT "Medication_route_check" CHECK (("routeCode" IS NULL AND "routeVersion" IS NULL) OR ("routeCode" IS NOT NULL AND "routeVersion" IS NOT NULL));
ALTER TABLE "Medication" ADD CONSTRAINT "Medication_form_check" CHECK (("formCode" IS NULL AND "formVersion" IS NULL) OR ("formCode" IS NOT NULL AND "formVersion" IS NOT NULL));
-- A reported dose has both parts and belongs to a dose that was taken.
ALTER TABLE "MedicationDoseLog" ADD CONSTRAINT "MedicationDoseLog_reported_dose_check" CHECK (
  ("reportedDoseAmount" IS NULL AND "reportedDoseUnitCode" IS NULL)
  OR ("reportedDoseAmount" IS NOT NULL AND "reportedDoseAmount" > 0 AND "reportedDoseUnitCode" IS NOT NULL AND "status" = 'TAKEN'));

COMMIT;
