-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'PENDING_VERIFICATION', 'SUSPENDED', 'DELETED');

-- CreateEnum
CREATE TYPE "RecordSource" AS ENUM ('USER_ENTERED', 'AI_EXTRACTED', 'CLINICIAN_ENTERED', 'DEVICE_IMPORTED', 'SYSTEM_GENERATED');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('UNVERIFIED', 'USER_CONFIRMED', 'CLINICIAN_CONFIRMED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ConsentType" AS ENUM ('HEALTH_DATA_PROCESSING', 'AI_PROCESSING', 'DOCUMENT_PROCESSING', 'ANALYTICS', 'RESEARCH', 'THIRD_PARTY_SHARING', 'NOTIFICATIONS');

-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('GRANTED', 'WITHDRAWN', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ConditionStatus" AS ENUM ('ACTIVE', 'MANAGED', 'INACTIVE', 'RESOLVED', 'UNDER_INVESTIGATION');

-- CreateEnum
CREATE TYPE "HealthEventType" AS ENUM ('SYMPTOM', 'DIAGNOSIS', 'TREATMENT', 'MEDICATION', 'LAB_RESULT', 'APPOINTMENT', 'PROCEDURE', 'LIFESTYLE', 'OTHER');

-- CreateEnum
CREATE TYPE "SymptomSeverity" AS ENUM ('MILD', 'MODERATE', 'SEVERE', 'VERY_SEVERE');

-- CreateEnum
CREATE TYPE "BleedingIntensity" AS ENUM ('SPOTTING', 'LIGHT', 'MEDIUM', 'HEAVY');

-- CreateEnum
CREATE TYPE "MedicationStatus" AS ENUM ('ACTIVE', 'PAUSED', 'COMPLETED', 'DISCONTINUED');

-- CreateEnum
CREATE TYPE "MeasurementType" AS ENUM ('WEIGHT', 'HEIGHT', 'BLOOD_PRESSURE_SYSTOLIC', 'BLOOD_PRESSURE_DIASTOLIC', 'BODY_TEMPERATURE', 'BLOOD_GLUCOSE', 'HEART_RATE', 'OTHER');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('LAB_REPORT', 'PRESCRIPTION', 'SCAN_REPORT', 'DISCHARGE_SUMMARY', 'MEDICAL_HISTORY', 'OTHER');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('UPLOADED', 'PROCESSING', 'AWAITING_REVIEW', 'CONFIRMED', 'FAILED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ExtractionStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'NEEDS_REVIEW', 'FAILED');

-- CreateEnum
CREATE TYPE "SharePermissionStatus" AS ENUM ('PENDING', 'ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATE', 'READ', 'UPDATE', 'DELETE', 'EXPORT', 'SHARE', 'REVOKE_ACCESS', 'LOGIN', 'LOGOUT', 'CONSENT_CHANGE');

-- CreateEnum
CREATE TYPE "CyclePredictionType" AS ENUM ('NEXT_PERIOD', 'OVULATION', 'FERTILE_WINDOW_START', 'FERTILE_WINDOW_END');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "status" "AccountStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "emailVerifiedAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthProfile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "displayName" TEXT,
    "dateOfBirth" TIMESTAMP(3),
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
    "countryCode" TEXT,
    "reproductiveHistory" JSONB,
    "familyHistory" JSONB,
    "profileMetadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthConsent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "ConsentType" NOT NULL,
    "status" "ConsentStatus" NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "purpose" TEXT,
    "grantedAt" TIMESTAMP(3),
    "withdrawnAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HealthConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SharePermission" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "scopes" TEXT[],
    "status" "SharePermissionStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3),
    "grantedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SharePermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicalCondition" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "status" "ConditionStatus" NOT NULL DEFAULT 'UNDER_INVESTIGATION',
    "diagnosedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicalCondition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HealthEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conditionId" TEXT,
    "type" "HealthEventType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HealthEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SymptomEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conditionId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "severity" "SymptomSeverity",
    "bodyLocation" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "associatedFactors" JSONB,
    "impact" TEXT,
    "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SymptomEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CycleRecord" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3),
    "bleedingIntensity" "BleedingIntensity",
    "cycleNotes" TEXT,
    "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CycleRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CyclePrediction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cycleRecordId" TEXT,
    "type" "CyclePredictionType" NOT NULL,
    "predictedDate" TIMESTAMP(3) NOT NULL,
    "confidence" DECIMAL(5,4),
    "algorithmVersion" TEXT,
    "metadata" JSONB,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CyclePrediction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Medication" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conditionId" TEXT,
    "name" TEXT NOT NULL,
    "dosage" TEXT,
    "dosageUnit" TEXT,
    "frequency" TEXT,
    "route" TEXT,
    "instructions" TEXT,
    "prescribedBy" TEXT,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "status" "MedicationStatus" NOT NULL DEFAULT 'ACTIVE',
    "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Medication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Measurement" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "MeasurementType" NOT NULL,
    "value" DECIMAL(12,4) NOT NULL,
    "unit" TEXT NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL,
    "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Measurement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MedicalDocument" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "DocumentType" NOT NULL,
    "status" "DocumentStatus" NOT NULL DEFAULT 'UPLOADED',
    "originalFilename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" BIGINT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "checksum" TEXT,
    "documentDate" TIMESTAMP(3),
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MedicalDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentExtraction" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "status" "ExtractionStatus" NOT NULL DEFAULT 'PENDING',
    "extractedTextReference" TEXT,
    "extractedData" JSONB,
    "confidence" DECIMAL(5,4),
    "processingVersion" TEXT,
    "failureReason" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentExtraction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LaboratoryResult" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conditionId" TEXT,
    "sourceDocumentId" TEXT,
    "testName" TEXT NOT NULL,
    "testCode" TEXT,
    "value" DECIMAL(14,5),
    "textValue" TEXT,
    "unit" TEXT,
    "referenceRange" TEXT,
    "collectedAt" TIMESTAMP(3),
    "reportedAt" TIMESTAMP(3),
    "laboratoryName" TEXT,
    "source" "RecordSource" NOT NULL DEFAULT 'USER_ENTERED',
    "verification" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LaboratoryResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "action" "AuditAction" NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT,
    "metadata" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_status_idx" ON "User"("status");

-- CreateIndex
CREATE UNIQUE INDEX "HealthProfile_userId_key" ON "HealthProfile"("userId");

-- CreateIndex
CREATE INDEX "HealthConsent_userId_type_createdAt_idx" ON "HealthConsent"("userId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "HealthConsent_status_idx" ON "HealthConsent"("status");

-- CreateIndex
CREATE INDEX "SharePermission_ownerId_status_idx" ON "SharePermission"("ownerId", "status");

-- CreateIndex
CREATE INDEX "SharePermission_recipientId_status_idx" ON "SharePermission"("recipientId", "status");

-- CreateIndex
CREATE INDEX "MedicalCondition_userId_status_idx" ON "MedicalCondition"("userId", "status");

-- CreateIndex
CREATE INDEX "MedicalCondition_code_idx" ON "MedicalCondition"("code");

-- CreateIndex
CREATE INDEX "HealthEvent_userId_occurredAt_idx" ON "HealthEvent"("userId", "occurredAt");

-- CreateIndex
CREATE INDEX "HealthEvent_conditionId_occurredAt_idx" ON "HealthEvent"("conditionId", "occurredAt");

-- CreateIndex
CREATE INDEX "HealthEvent_type_occurredAt_idx" ON "HealthEvent"("type", "occurredAt");

-- CreateIndex
CREATE INDEX "SymptomEntry_userId_startedAt_idx" ON "SymptomEntry"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "SymptomEntry_userId_name_idx" ON "SymptomEntry"("userId", "name");

-- CreateIndex
CREATE INDEX "SymptomEntry_conditionId_startedAt_idx" ON "SymptomEntry"("conditionId", "startedAt");

-- CreateIndex
CREATE INDEX "CycleRecord_userId_periodStart_idx" ON "CycleRecord"("userId", "periodStart");

-- CreateIndex
CREATE INDEX "CyclePrediction_userId_type_generatedAt_idx" ON "CyclePrediction"("userId", "type", "generatedAt");

-- CreateIndex
CREATE INDEX "CyclePrediction_cycleRecordId_idx" ON "CyclePrediction"("cycleRecordId");

-- CreateIndex
CREATE INDEX "Medication_userId_status_idx" ON "Medication"("userId", "status");

-- CreateIndex
CREATE INDEX "Medication_conditionId_idx" ON "Medication"("conditionId");

-- CreateIndex
CREATE INDEX "Measurement_userId_type_measuredAt_idx" ON "Measurement"("userId", "type", "measuredAt");

-- CreateIndex
CREATE UNIQUE INDEX "MedicalDocument_storageKey_key" ON "MedicalDocument"("storageKey");

-- CreateIndex
CREATE INDEX "MedicalDocument_userId_uploadedAt_idx" ON "MedicalDocument"("userId", "uploadedAt");

-- CreateIndex
CREATE INDEX "MedicalDocument_userId_type_idx" ON "MedicalDocument"("userId", "type");

-- CreateIndex
CREATE INDEX "MedicalDocument_status_idx" ON "MedicalDocument"("status");

-- CreateIndex
CREATE INDEX "DocumentExtraction_documentId_status_idx" ON "DocumentExtraction"("documentId", "status");

-- CreateIndex
CREATE INDEX "LaboratoryResult_userId_testName_collectedAt_idx" ON "LaboratoryResult"("userId", "testName", "collectedAt");

-- CreateIndex
CREATE INDEX "LaboratoryResult_conditionId_idx" ON "LaboratoryResult"("conditionId");

-- CreateIndex
CREATE INDEX "LaboratoryResult_sourceDocumentId_idx" ON "LaboratoryResult"("sourceDocumentId");

-- CreateIndex
CREATE INDEX "AuditEvent_actorId_occurredAt_idx" ON "AuditEvent"("actorId", "occurredAt");

-- CreateIndex
CREATE INDEX "AuditEvent_resourceType_resourceId_idx" ON "AuditEvent"("resourceType", "resourceId");

-- CreateIndex
CREATE INDEX "AuditEvent_occurredAt_idx" ON "AuditEvent"("occurredAt");

-- AddForeignKey
ALTER TABLE "HealthProfile" ADD CONSTRAINT "HealthProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthConsent" ADD CONSTRAINT "HealthConsent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharePermission" ADD CONSTRAINT "SharePermission_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharePermission" ADD CONSTRAINT "SharePermission_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicalCondition" ADD CONSTRAINT "MedicalCondition_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthEvent" ADD CONSTRAINT "HealthEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HealthEvent" ADD CONSTRAINT "HealthEvent_conditionId_fkey" FOREIGN KEY ("conditionId") REFERENCES "MedicalCondition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SymptomEntry" ADD CONSTRAINT "SymptomEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SymptomEntry" ADD CONSTRAINT "SymptomEntry_conditionId_fkey" FOREIGN KEY ("conditionId") REFERENCES "MedicalCondition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CycleRecord" ADD CONSTRAINT "CycleRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CyclePrediction" ADD CONSTRAINT "CyclePrediction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CyclePrediction" ADD CONSTRAINT "CyclePrediction_cycleRecordId_fkey" FOREIGN KEY ("cycleRecordId") REFERENCES "CycleRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Medication" ADD CONSTRAINT "Medication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Medication" ADD CONSTRAINT "Medication_conditionId_fkey" FOREIGN KEY ("conditionId") REFERENCES "MedicalCondition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Measurement" ADD CONSTRAINT "Measurement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MedicalDocument" ADD CONSTRAINT "MedicalDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentExtraction" ADD CONSTRAINT "DocumentExtraction_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "MedicalDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LaboratoryResult" ADD CONSTRAINT "LaboratoryResult_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LaboratoryResult" ADD CONSTRAINT "LaboratoryResult_conditionId_fkey" FOREIGN KEY ("conditionId") REFERENCES "MedicalCondition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LaboratoryResult" ADD CONSTRAINT "LaboratoryResult_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "MedicalDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
