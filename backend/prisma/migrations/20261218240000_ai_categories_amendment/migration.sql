-- M13.2 stage A, amendment A1 to the accepted M13.1 (frozen plan D2): two more kinds of her records FEMME AI may be allowed to use,
-- measurements and profile (with allergies, family history and goals). Additive: two enum values.

ALTER TYPE "AiCategory" ADD VALUE IF NOT EXISTS 'MEASUREMENTS';
ALTER TYPE "AiCategory" ADD VALUE IF NOT EXISTS 'PROFILE';
