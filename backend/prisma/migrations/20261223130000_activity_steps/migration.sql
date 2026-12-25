ALTER TABLE "ActivityEntry" ADD COLUMN "steps" INTEGER;
ALTER TABLE "BehaviourSetting" ADD COLUMN "addStepsAutomatically" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BehaviourDay" ADD COLUMN "activityEntryId" TEXT;
