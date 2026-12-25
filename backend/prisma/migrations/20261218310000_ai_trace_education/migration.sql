-- M13.4 stage B (frozen plan D7): the reviewed content an answer showed, by key. Additive: one defaulted column. Keys of governed content, never text.
BEGIN;
ALTER TABLE "AiTrace" ADD COLUMN "education" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
COMMIT;
