-- Timeline source date indexes.

CREATE INDEX "MedicalCondition_userId_diagnosedAt_idx" ON "MedicalCondition" ("userId", "diagnosedAt");
CREATE INDEX "MedicalCondition_userId_resolvedAt_idx" ON "MedicalCondition" ("userId", "resolvedAt");
CREATE INDEX "SymptomEntry_userId_endedAt_idx" ON "SymptomEntry" ("userId", "endedAt");
CREATE INDEX "CycleRecord_userId_periodEnd_idx" ON "CycleRecord" ("userId", "periodEnd");
CREATE INDEX "CyclePrediction_userId_predictedDate_idx" ON "CyclePrediction" ("userId", "predictedDate");
CREATE INDEX "Medication_userId_prescribedAt_idx" ON "Medication" ("userId", "prescribedAt");
CREATE INDEX "Medication_userId_startedAt_idx" ON "Medication" ("userId", "startedAt");
CREATE INDEX "Medication_userId_endedAt_idx" ON "Medication" ("userId", "endedAt");
CREATE INDEX "MedicationSchedule_userId_startsAt_idx" ON "MedicationSchedule" ("userId", "startsAt");
CREATE INDEX "MedicationSchedule_userId_endsAt_idx" ON "MedicationSchedule" ("userId", "endsAt");
CREATE INDEX "MedicationDoseLog_userId_takenAt_idx" ON "MedicationDoseLog" ("userId", "takenAt");
CREATE INDEX "MedicationDoseLog_userId_scheduledFor_idx" ON "MedicationDoseLog" ("userId", "scheduledFor");
CREATE INDEX "MedicationReaction_userId_endedAt_idx" ON "MedicationReaction" ("userId", "endedAt");
CREATE INDEX "Measurement_userId_measuredAt_idx" ON "Measurement" ("userId", "measuredAt");
CREATE INDEX "MedicalDocument_userId_documentDate_idx" ON "MedicalDocument" ("userId", "documentDate");
CREATE INDEX "LaboratoryResult_userId_collectedAt_idx" ON "LaboratoryResult" ("userId", "collectedAt");
CREATE INDEX "LaboratoryResult_userId_reportedAt_idx" ON "LaboratoryResult" ("userId", "reportedAt");
