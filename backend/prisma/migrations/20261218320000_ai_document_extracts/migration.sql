-- M13.4 stage D (frozen plan D19): a kind of her records of its own for the values read from her uploaded reports, including values she has
-- not yet confirmed. Additive: one enum value. It is a new kind, not a widening of "Laboratory results", because widening what an existing
-- consent covers would change what she agreed to. It is off unless she turns it on.

ALTER TYPE "AiCategory" ADD VALUE IF NOT EXISTS 'DOCUMENT_EXTRACTS';
