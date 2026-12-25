-- M1.3: consent type for wearable, device-usage and behavioural purposes
-- (CON-006). Additive. Kept in its own migration because PostgreSQL does not
-- allow a new enum value to be used in the transaction that adds it.
ALTER TYPE "ConsentType" ADD VALUE IF NOT EXISTS 'DEVICE_DATA_PROCESSING';
