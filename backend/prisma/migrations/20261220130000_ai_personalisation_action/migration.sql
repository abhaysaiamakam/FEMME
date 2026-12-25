-- M14.5 (AI and personalisation across the platform, frozen plan 2026-12-20): FEMME AI may set four of her experience preferences by chat,
-- as a controlled action she confirms with the same confirmation token as every other action.
ALTER TYPE "AiDraftKind" ADD VALUE IF NOT EXISTS 'PERSONALISATION_PREFERENCE';
