import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  AuditAction,
  DocumentStatus,
  DocumentType,
  ExtractionStatus,
  HealthEventType,
  MeasurementType,
  MedicationDoseStatus,
  MedicationFrequencyType,
  ReproductiveObservationType,
} from '../src/generated/prisma/client.js';
import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { PERMISSION_SCOPES } from '../src/modules/access-control/constants/permission-scopes.js';
import { EDITABLE_HEALTH_RECORD_TABLES } from '../src/modules/health-records/health-record-registry.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { setRevisionContext, type RevisionContext } from '../src/modules/health-records/record-revision.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { expectDbError } from './helpers/db-error.js';

/**
 * Correction history (M2.2, ADR-043; HDF-006/013/020/021/041):
 * every patient edit of every editable record type creates exactly one
 * immutable revision in the same statement; edits without a valid context,
 * from IMPORT/AI, or for another owner are refused by the database; deletion
 * removes the record and its history and leaves a content-free audit event.
 */
describe('Record revisions (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let owner: { id: string; token: string };
  let other: { id: string; token: string };
  const userIds: string[] = [];

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const patient = WORKFLOW_PROVENANCE.patientStructuredEntry;

  async function verifiedUser() {
    const account = await createVerifiedAccount(app, prisma);
    userIds.push(account.userId);
    const session = await login(app, account);
    return { id: account.userId, token: session.accessToken };
  }

  async function medicationOf(userId: string) {
    return prisma.medication.create({ data: { userId, name: 'Metformin', ...patient } });
  }

  async function labResultOf(userId: string) {
    const document = await prisma.medicalDocument.create({
      data: {
        userId,
        type: DocumentType.LAB_REPORT,
        status: DocumentStatus.CONFIRMED,
        originalFilename: 'lab.pdf',
        mimeType: 'application/pdf',
        fileSize: 10,
        storageKey: `e2e/revisions/${randomUUID()}.pdf`,
        ...WORKFLOW_PROVENANCE.documentUpload,
      },
    });
    const extraction = await prisma.documentExtraction.create({
      data: { documentId: document.id, status: ExtractionStatus.COMPLETED },
    });
    const observation = await prisma.documentObservation.create({
      data: { extractionId: extraction.id, position: 0, originalTestName: 'TSH', originalValue: '2.1', originalEvidence: 'TSH 2.1', sourcePage: 1 },
    });
    return prisma.laboratoryResult.create({
      data: {
        userId,
        testName: 'TSH',
        sourceDocumentId: document.id,
        sourceObservationId: observation.id,
        ...WORKFLOW_PROVENANCE.documentReviewConfirmation,
      },
    });
  }

  /** One patient edit per editable table, through its real API route. */
  type EditCase = {
    routeKey: string;
    table: string;
    create: (userId: string) => Promise<{ id: string; url: string; method?: 'patch' | 'put' }>;
    field: string;
    before: unknown;
    body: Record<string, unknown>;
    /** Owner-approved exemption from HDF-025's delete route (2026-12-05, DD-057). */
    deleteExemption?: string;
  };

  const cases: EditCase[] = [
    {
      routeKey: 'reproductive-history',
      table: 'ReproductiveHistory',
      create: async (userId) => {
        const row = await prisma.reproductiveHistory.create({ data: { userId, menarcheAgeYears: 12, ...patient } });
        return { id: row.id, url: '/health/profile/me/reproductive-history', method: 'put' };
      },
      field: 'menarcheAgeYears',
      before: 12,
      body: { menarcheAgeYears: 13 },
    },
    {
      routeKey: 'pregnancies',
      table: 'Pregnancy',
      create: async (userId) => {
        const row = await prisma.pregnancy.create({ data: { userId, status: 'ENDED', plurality: 1, ...patient } });
        return { id: row.id, url: `/health/profile/me/pregnancies/${row.id}` };
      },
      field: 'plurality',
      before: 1,
      body: { plurality: 2 },
    },
    {
      routeKey: 'contraception',
      table: 'ContraceptionPeriod',
      create: async (userId) => {
        const row = await prisma.contraceptionPeriod.create({ data: { userId, method: 'OTHER', methodDetail: 'Ring', startedPrecision: 'UNKNOWN', isCurrent: true, ...patient } });
        return { id: row.id, url: `/health/profile/me/contraception/${row.id}` };
      },
      field: 'methodDetail',
      before: 'Ring',
      body: { methodDetail: 'Vaginal ring' },
    },
    {
      routeKey: 'allergies',
      table: 'Allergy',
      create: async (userId) => {
        const row = await prisma.allergy.create({ data: { userId, substance: 'Penicillin', category: 'DRUG', assertion: 'SUSPECTED', clinicalStatus: 'ACTIVE', reaction: 'Rash', ...patient } });
        return { id: row.id, url: `/health/profile/me/allergies/${row.id}` };
      },
      field: 'reaction',
      before: 'Rash',
      body: { reaction: 'Itchy rash' },
    },
    {
      routeKey: 'appointments',
      table: 'Appointment',
      create: async (userId) => {
        const row = await prisma.appointment.create({ data: { userId, kind: 'ANTENATAL', title: 'Scan', day: new Date('2026-06-01T00:00:00.000Z'), ...patient } });
        return { id: row.id, url: `/health/appointments/${row.id}` };
      },
      field: 'title',
      before: 'Scan',
      body: { title: 'Growth scan', expectedRevision: 1 },
    },
    {
      routeKey: 'appointment-notes',
      table: 'AppointmentNote',
      create: async (userId) => {
        const appointment = await prisma.appointment.create({ data: { userId, kind: 'OTHER', title: 'Visit', day: new Date('2026-06-01T00:00:00.000Z'), ...patient } });
        const row = await prisma.appointmentNote.create({ data: { userId, appointmentId: appointment.id, kind: 'QUESTION', text: 'Ask about sleep', ...patient } });
        return { id: row.id, url: `/health/appointments/${appointment.id}/notes/${row.id}` };
      },
      field: 'text',
      before: 'Ask about sleep',
      body: { text: 'Ask about my sleep', expectedRevision: 1 },
    },
    {
      routeKey: 'plan-items',
      table: 'PlanItem',
      create: async (userId) => {
        const pregnancy = await prisma.pregnancy.create({ data: { userId, status: 'ONGOING', ...patient } });
        const row = await prisma.planItem.create({ data: { userId, pregnancyId: pregnancy.id, kind: 'CHECKLIST', section: 'Bag', text: 'Charger', ...patient } });
        return { id: row.id, url: `/health/pregnancy/${pregnancy.id}/plan-items/${row.id}` };
      },
      field: 'text',
      before: 'Charger',
      body: { text: 'Phone charger', expectedRevision: 1 },
    },
    {
      routeKey: 'family-history',
      table: 'FamilyHistoryEntry',
      create: async (userId) => {
        const row = await prisma.familyHistoryEntry.create({ data: { userId, relative: 'MOTHER', conditionText: 'Thyroid', ...patient } });
        return { id: row.id, url: `/health/profile/me/family-history/${row.id}` };
      },
      field: 'conditionText',
      before: 'Thyroid',
      body: { conditionText: 'Hypothyroidism' },
    },
    {
      routeKey: 'lifestyle',
      table: 'LifestyleProfile',
      create: async (userId) => {
        const row = await prisma.lifestyleProfile.create({ data: { userId, smokingStatus: 'NEVER', ...patient } });
        return { id: row.id, url: '/health/profile/me/lifestyle', method: 'put' };
      },
      field: 'smokingStatus',
      before: 'NEVER',
      body: { smokingStatus: 'FORMER' },
    },
    {
      routeKey: 'goals',
      table: 'HealthGoal',
      create: async (userId) => {
        const row = await prisma.healthGoal.create({ data: { userId, goalKey: 'OTHER', customText: 'Walk daily', status: 'ACTIVE', ...patient } });
        return { id: row.id, url: `/health/profile/me/goals/${row.id}` };
      },
      field: 'customText',
      before: 'Walk daily',
      body: { customText: 'Walk every day' },
    },
    {
      routeKey: 'profile',
      table: 'HealthProfile',
      create: async (userId) => {
        const row = await prisma.healthProfile.create({ data: { userId, displayName: 'Ananya', ...patient } });
        return { id: row.id, url: '/health/profile/me', method: 'put' };
      },
      field: 'displayName',
      before: 'Ananya',
      body: { displayName: 'Ananya R' },
      deleteExemption: 'Profile deletion would remove frozen legacy columns kept until M2.7 (ADR-048, OD-8); deferred to DD-057',
    },
    {
      routeKey: 'conditions',
      table: 'MedicalCondition',
      create: async (userId) => {
        const row = await prisma.medicalCondition.create({ data: { userId, name: 'Asthma', ...patient } });
        return { id: row.id, url: `/health/conditions/${row.id}` };
      },
      field: 'name',
      before: 'Asthma',
      body: { name: 'Mild asthma' },
    },
    {
      routeKey: 'events',
      table: 'HealthEvent',
      create: async (userId) => {
        const row = await prisma.healthEvent.create({
          data: { userId, type: HealthEventType.OTHER, title: 'Clinic visit', occurredAt: new Date('2026-10-01T09:00:00Z'), ...patient },
        });
        return { id: row.id, url: `/health/events/${row.id}` };
      },
      field: 'title',
      before: 'Clinic visit',
      body: { title: 'GP visit' },
    },
    {
      routeKey: 'symptoms',
      table: 'SymptomEntry',
      create: async (userId) => {
        const row = await prisma.symptomEntry.create({ data: { userId, name: 'Headache', startedAt: new Date('2026-10-02T09:00:00Z'), ...patient } });
        return { id: row.id, url: `/health/symptoms/${row.id}` };
      },
      field: 'name',
      before: 'Headache',
      body: { name: 'Migraine' },
    },
    {
      routeKey: 'sleep',
      table: 'SleepEntry',
      create: async (userId) => {
        const row = await prisma.sleepEntry.create({ data: { userId, startedAt: new Date('2026-10-02T22:00:00Z'), quality: 'POOR', ...patient } });
        return { id: row.id, url: `/health/sleep/${row.id}` };
      },
      field: 'quality',
      before: 'POOR',
      body: { quality: 'GOOD' },
    },
    {
      routeKey: 'activities',
      table: 'ActivityEntry',
      create: async (userId) => {
        const row = await prisma.activityEntry.create({ data: { userId, name: 'Walking', termMapping: 'UNMAPPED', startedAt: new Date('2026-10-02T07:00:00Z'), ...patient } });
        return { id: row.id, url: `/health/activities/${row.id}` };
      },
      field: 'name',
      before: 'Walking',
      body: { name: 'Swimming' },
    },
    {
      routeKey: 'food',
      table: 'FoodEntry',
      create: async (userId) => {
        const row = await prisma.foodEntry.create({ data: { userId, mealType: 'LUNCH', description: 'Rice and dal', occurredAt: new Date('2026-10-02T13:00:00Z'), ...patient } });
        return { id: row.id, url: `/health/food/${row.id}` };
      },
      field: 'description',
      before: 'Rice and dal',
      body: { description: 'Rice, dal and curd' },
    },
    {
      routeKey: 'hydration',
      table: 'HydrationEntry',
      create: async (userId) => {
        const row = await prisma.hydrationEntry.create({ data: { userId, amount: 250, unit: 'mL', unitCode: 'mL', unitMapping: 'EXACT', drink: 'Buttermilk', termMapping: 'UNMAPPED', occurredAt: new Date('2026-10-02T13:00:00Z'), ...patient } });
        return { id: row.id, url: `/health/hydration/${row.id}` };
      },
      field: 'drink',
      before: 'Buttermilk',
      body: { drink: 'Lemon water' },
    },
    {
      routeKey: 'check-ins',
      table: 'WellbeingCheckIn',
      create: async (userId) => {
        const row = await prisma.wellbeingCheckIn.create({ data: { userId, kind: 'STRESS', stressLevel: 'HIGH', occurredAt: new Date('2026-10-02T13:00:00Z'), ...patient } });
        return { id: row.id, url: `/health/check-ins/${row.id}` };
      },
      field: 'stressLevel',
      before: 'HIGH',
      body: { stressLevel: 'LOW' },
    },
    {
      routeKey: 'journal',
      table: 'JournalEntry',
      create: async (userId) => {
        const row = await prisma.journalEntry.create({ data: { userId, content: 'First words', occurredAt: new Date('2026-10-02T21:00:00Z'), ...patient } });
        return { id: row.id, url: `/health/journal/${row.id}` };
      },
      field: 'content',
      before: 'First words',
      body: { content: 'Second words' },
    },
    {
      routeKey: 'migraine-episodes',
      table: 'MigraineEpisode',
      create: async (userId) => {
        const headache = await prisma.symptomEntry.create({ data: { userId, name: 'Headache', termCode: 'HEADACHE', termVocabulary: 'symptom', termDisplay: 'Headache', termVersion: 1, termMapping: 'MAPPED', startedOn: new Date('2026-03-01'), startedPrecision: 'DAY', ...patient } });
        const row = await prisma.migraineEpisode.create({ data: { userId, symptomEntryId: headache.id, listsVersion: 1, nausea: false, ...patient } });
        return { id: row.id, url: `/health/modules/migraine/episodes/${row.id}` };
      },
      field: 'nausea',
      before: false,
      body: { details: { nausea: true } },
    },
    {
      routeKey: 'migraine-medicines',
      table: 'MigraineEpisodeMedicine',
      create: async (userId) => {
        const headache = await prisma.symptomEntry.create({ data: { userId, name: 'Headache', startedOn: new Date('2026-03-01'), startedPrecision: 'DAY', ...patient } });
        const episode = await prisma.migraineEpisode.create({ data: { userId, symptomEntryId: headache.id, listsVersion: 1, ...patient } });
        const medication = await prisma.medication.create({ data: { userId, name: 'Synthetic medicine', status: 'ACTIVE', ...patient } });
        const dose = await prisma.medicationDoseLog.create({ data: { userId, medicationId: medication.id, status: 'TAKEN', takenAt: new Date('2026-03-01T08:00:00Z'), ...patient } });
        const row = await prisma.migraineEpisodeMedicine.create({ data: { userId, episodeId: episode.id, doseLogId: dose.id, response: 'NOT_SURE', ...patient } });
        return { id: row.id, url: `/health/modules/migraine/medicines/${row.id}` };
      },
      field: 'response',
      before: 'NOT_SURE',
      body: { response: 'HELPED' },
    },
    {
      routeKey: 'skin-hair',
      table: 'SkinHairDetail',
      create: async (userId) => {
        const acne = await prisma.symptomEntry.create({ data: { userId, name: 'Acne', startedOn: new Date('2026-03-01'), startedPrecision: 'DAY', ...patient } });
        const row = await prisma.skinHairDetail.create({ data: { userId, symptomEntryId: acne.id, areas: ['FACE'], listsVersion: 1, ...patient } });
        return { id: row.id, url: `/health/modules/pcos/areas/${row.id}` };
      },
      field: 'areas',
      before: ['FACE'],
      body: { areas: ['CHIN'] },
    },
    {
      routeKey: 'pain-details',
      table: 'PainDetail',
      create: async (userId) => {
        const pain = await prisma.symptomEntry.create({ data: { userId, name: 'Cramps', startedOn: new Date('2026-03-01'), startedPrecision: 'DAY', ...patient } });
        const row = await prisma.painDetail.create({ data: { userId, symptomEntryId: pain.id, listsVersion: 1, duringSex: false, ...patient } });
        return { id: row.id, url: `/health/modules/pain/details/${row.id}` };
      },
      field: 'duringSex',
      before: false,
      body: { details: { duringSex: true } },
    },
    {
      routeKey: 'pain-medicines',
      table: 'PainDetailMedicine',
      create: async (userId) => {
        const pain = await prisma.symptomEntry.create({ data: { userId, name: 'Cramps', startedOn: new Date('2026-03-01'), startedPrecision: 'DAY', ...patient } });
        const detail = await prisma.painDetail.create({ data: { userId, symptomEntryId: pain.id, listsVersion: 1, ...patient } });
        const medication = await prisma.medication.create({ data: { userId, name: 'Synthetic medicine', status: 'ACTIVE', ...patient } });
        const dose = await prisma.medicationDoseLog.create({ data: { userId, medicationId: medication.id, status: 'TAKEN', takenAt: new Date('2026-03-01T08:00:00Z'), ...patient } });
        const row = await prisma.painDetailMedicine.create({ data: { userId, painDetailId: detail.id, doseLogId: dose.id, response: 'NOT_SURE', ...patient } });
        return { id: row.id, url: `/health/modules/pain/medicines/${row.id}` };
      },
      field: 'response',
      before: 'NOT_SURE',
      body: { response: 'HELPED' },
    },
    {
      routeKey: 'bleeding-days',
      table: 'BleedingDay',
      create: async (userId) => {
        // One entry per day: each created row takes its own day.
        const day = new Date(Date.UTC(2026, 0, 1) + (await prisma.bleedingDay.count({ where: { userId } })) * 86_400_000);
        const row = await prisma.bleedingDay.create({ data: { userId, day, intensity: 'LIGHT', ...patient } });
        return { id: row.id, url: `/health/bleeding-days/${row.id}` };
      },
      field: 'intensity',
      before: 'LIGHT',
      body: { intensity: 'HEAVY' },
    },
    {
      routeKey: 'trying-periods',
      table: 'TryingPeriod',
      create: async (userId) => {
        const startedOn = new Date(Date.UTC(2020, 0, 1) + (await prisma.tryingPeriod.count({ where: { userId } })) * 40 * 86_400_000);
        const row = await prisma.tryingPeriod.create({ data: { userId, startedOn, endedOn: new Date(startedOn.getTime() + 86_400_000), ending: 'PAUSED', ...patient } });
        return { id: row.id, url: `/health/fertility/trying-periods/${row.id}` };
      },
      field: 'ending',
      before: 'PAUSED',
      body: { ending: 'STOPPED', expectedRevision: 1 },
    },
    {
      routeKey: 'pregnancy-photos',
      table: 'PregnancyPhoto',
      create: async (userId) => {
        const pregnancy = await prisma.pregnancy.create({ data: { userId, status: 'ENDED', ...patient } });
        const id = randomUUID();
        const row = await prisma.pregnancyPhoto.create({ data: { userId, pregnancyId: pregnancy.id, day: new Date('2026-01-01T00:00:00Z'), caption: 'First caption', storageKey: `documents/e2e/${id}`, mimeType: 'image/jpeg', fileSize: 10, checksum: 'b'.repeat(64), ...patient } });
        return { id: row.id, url: `/health/pregnancy/${pregnancy.id}/photos/${row.id}` };
      },
      field: 'caption',
      before: 'First caption',
      body: { caption: 'Second caption', expectedRevision: 1 },
    },
    {
      routeKey: 'pregnancy-body-changes',
      table: 'PregnancyBodyChange',
      create: async (userId) => {
        const pregnancy = await prisma.pregnancy.create({ data: { userId, status: 'ENDED', ...patient } });
        const row = await prisma.pregnancyBodyChange.create({ data: { userId, pregnancyId: pregnancy.id, day: new Date('2026-01-01T00:00:00Z'), category: 'SKIN', note: 'First note', ...patient } });
        return { id: row.id, url: `/health/pregnancy/${pregnancy.id}/body-changes/${row.id}` };
      },
      field: 'note',
      before: 'First note',
      body: { note: 'Second note', expectedRevision: 1 },
    },
    {
      routeKey: 'pregnancy-milestones',
      table: 'PregnancyMilestone',
      create: async (userId) => {
        const pregnancy = await prisma.pregnancy.create({ data: { userId, status: 'ENDED', ...patient } });
        const row = await prisma.pregnancyMilestone.create({ data: { userId, pregnancyId: pregnancy.id, title: 'First note', day: new Date('2026-01-01T00:00:00Z'), ...patient } });
        return { id: row.id, url: `/health/pregnancy/${pregnancy.id}/milestones/${row.id}` };
      },
      field: 'title',
      before: 'First note',
      body: { title: 'Second note', expectedRevision: 1 },
    },
    {
      routeKey: 'pregnancy-dating',
      table: 'PregnancyDating',
      create: async (userId) => {
        const pregnancy = await prisma.pregnancy.create({ data: { userId, status: 'ENDED', ...patient } });
        const row = await prisma.pregnancyDating.create({ data: { userId, pregnancyId: pregnancy.id, basis: 'LAST_PERIOD', basisDate: new Date('2026-01-01T00:00:00Z'), ...patient } });
        return { id: row.id, url: `/health/pregnancy/${pregnancy.id}/dating/${row.id}` };
      },
      field: 'basisDate',
      before: '2026-01-01',
      body: { basisDate: '2026-01-02', expectedRevision: 1 },
    },
    {
      routeKey: 'life-stage',
      table: 'LifeStageEntry',
      create: async (userId) => {
        const position = (await prisma.lifeStageEntry.count({ where: { userId } })) + 1;
        const row = await prisma.lifeStageEntry.create({ data: { userId, stage: 'TRACKING', position, effectiveOn: new Date('2026-01-01T00:00:00Z'), ...patient } });
        return { id: row.id, url: `/life-stage/entries/${row.id}` };
      },
      field: 'effectiveOn',
      before: '2026-01-01',
      body: { day: '2026-01-02', expectedRevision: 1 },
    },
    {
      routeKey: 'pregnancy-tests',
      table: 'PregnancyTest',
      create: async (userId) => {
        const day = new Date(Date.UTC(2026, 0, 1) + (await prisma.pregnancyTest.count({ where: { userId } })) * 86_400_000);
        const row = await prisma.pregnancyTest.create({ data: { userId, day, result: 'NEGATIVE', ...patient } });
        return { id: row.id, url: `/health/fertility/pregnancy-tests/${row.id}` };
      },
      field: 'result',
      before: 'NEGATIVE',
      body: { result: 'POSITIVE', expectedRevision: 1 },
    },
    {
      routeKey: 'pmdd-days',
      table: 'PmddDay',
      create: async (userId) => {
        // One entry per day: each created row takes its own day.
        const day = new Date(Date.UTC(2026, 0, 1) + (await prisma.pmddDay.count({ where: { userId } })) * 86_400_000);
        const row = await prisma.pmddDay.create({ data: { userId, day, anxiety: 'A_LITTLE', ...patient } });
        return { id: row.id, url: `/health/modules/pmdd/days/${row.id}` };
      },
      field: 'anxiety',
      before: 'A_LITTLE',
      body: { anxiety: 'SEVERE', expectedRevision: 1 },
    },
    {
      routeKey: 'cycles',
      table: 'CycleRecord',
      create: async (userId) => {
        const row = await prisma.cycleRecord.create({ data: { userId, periodStart: new Date('2026-10-03'), ...patient } });
        return { id: row.id, url: `/health/cycles/${row.id}` };
      },
      field: 'cycleNotes',
      before: null,
      body: { cycleNotes: 'Lighter than usual' },
    },
    {
      routeKey: 'reproductive-observations',
      table: 'ReproductiveObservation',
      create: async (userId) => {
        const row = await prisma.reproductiveObservation.create({
          data: { userId, type: ReproductiveObservationType.OTHER, observedOn: new Date('2026-10-04'), ...patient },
        });
        return { id: row.id, url: `/health/reproductive-observations/${row.id}` };
      },
      field: 'notes',
      before: null,
      body: { notes: 'Recorded in the morning' },
    },
    {
      routeKey: 'medications',
      table: 'Medication',
      create: async (userId) => {
        const row = await medicationOf(userId);
        return { id: row.id, url: `/health/medications/${row.id}` };
      },
      field: 'name',
      before: 'Metformin',
      body: { name: 'Metformin XR' },
    },
    {
      routeKey: 'medication-schedules',
      table: 'MedicationSchedule',
      create: async (userId) => {
        const medication = await medicationOf(userId);
        const row = await prisma.medicationSchedule.create({
          data: {
            userId,
            medicationId: medication.id,
            frequencyType: MedicationFrequencyType.DAILY,
            timesOfDay: ['08:00'],
            startsAt: new Date('2026-10-01T00:00:00Z'),
            ...patient,
          },
        });
        return { id: row.id, url: `/health/medications/${medication.id}/schedules/${row.id}` };
      },
      field: 'instructions',
      before: null,
      body: { instructions: 'With breakfast' },
    },
    {
      routeKey: 'medication-doses',
      table: 'MedicationDoseLog',
      create: async (userId) => {
        const medication = await medicationOf(userId);
        const row = await prisma.medicationDoseLog.create({
          data: { userId, medicationId: medication.id, status: MedicationDoseStatus.SKIPPED, ...patient },
        });
        return { id: row.id, url: `/health/medications/${medication.id}/doses/${row.id}` };
      },
      field: 'notes',
      before: null,
      body: { notes: 'Felt unwell' },
    },
    {
      routeKey: 'medication-reactions',
      table: 'MedicationReaction',
      create: async (userId) => {
        const medication = await medicationOf(userId);
        const row = await prisma.medicationReaction.create({
          data: { userId, medicationId: medication.id, name: 'Nausea', startedAt: new Date('2026-10-05T09:00:00Z'), ...patient },
        });
        return { id: row.id, url: `/health/medications/${medication.id}/reactions/${row.id}` };
      },
      field: 'name',
      before: 'Nausea',
      body: { name: 'Mild nausea' },
    },
    {
      routeKey: 'measurements',
      table: 'Measurement',
      create: async (userId) => {
        const row = await prisma.measurement.create({
          data: { userId, type: MeasurementType.WEIGHT, value: 61.5, unit: 'kg', measuredAt: new Date('2026-10-06T07:00:00Z'), ...patient },
        });
        return { id: row.id, url: `/health/measurements/${row.id}` };
      },
      field: 'unit',
      before: 'kg',
      body: { value: 135.6, unit: 'lb' },
    },
    {
      routeKey: 'laboratory-results',
      table: 'LaboratoryResult',
      create: async (userId) => {
        const row = await labResultOf(userId);
        return { id: row.id, url: `/health/laboratory-results/${row.id}` };
      },
      field: 'testName',
      before: 'TSH',
      body: { testName: 'Thyroid-stimulating hormone' },
    },
  ];

  /** RecordRevision rows whose record no longer exists, across every editable table. */
  async function orphanRevisions() {
    const tables = EDITABLE_HEALTH_RECORD_TABLES.map((entry) => entry.table);
    const checks = tables.map(
      (table) => `SELECT r."id" FROM "RecordRevision" r WHERE r."recordTable" = '${table}' AND NOT EXISTS (SELECT 1 FROM "${table}" t WHERE t."id" = r."recordId")`,
    );
    return prisma.$queryRawUnsafe<Array<{ id: string }>>(checks.join(' UNION ALL '));
  }

  const asPatient = (actorId: string): RevisionContext => ({ actorKind: 'PATIENT', actorId, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT', note: null });

  async function updateWithContext(context: RevisionContext | null, id: string, data: Record<string, unknown>) {
    return prisma.$transaction(async (tx) => {
      if (context) await setRevisionContext(tx, context);
      await tx.measurement.update({ where: { id }, data });
    });
  }

  async function weightOf(userId: string) {
    return prisma.measurement.create({
      data: { userId, type: MeasurementType.WEIGHT, value: 60, unit: 'kg', measuredAt: new Date('2026-10-06T07:00:00Z'), ...patient },
    });
  }

  beforeAll(async () => {
    // M10.3: the migraine routes exist only while the module is open (preview) and switched on.
    process.env.FEMME_CONDITION_MODULES = 'preview';
    app = await createTestApp();
    delete process.env.FEMME_CONDITION_MODULES;
    prisma = app.get(PrismaService);
    owner = await verifiedUser();
    other = await verifiedUser();
    for (const userId of [owner.id, other.id]) await prisma.moduleSelection.create({ data: { userId, moduleKey: 'migraine', state: 'ENABLED' } });
    for (const userId of [owner.id, other.id]) await prisma.moduleSelection.create({ data: { userId, moduleKey: 'pcos', state: 'ENABLED' } });
    for (const userId of [owner.id, other.id]) await prisma.moduleSelection.create({ data: { userId, moduleKey: 'endometriosis', state: 'ENABLED' } });
  }, 60_000);

  beforeEach(async () => {
    for (const userId of [owner.id, other.id]) {
      await prisma.laboratoryResult.deleteMany({ where: { userId } });
      await prisma.medicalDocument.deleteMany({ where: { userId } });
      await prisma.measurement.deleteMany({ where: { userId } });
      await prisma.medication.deleteMany({ where: { userId } });
      await prisma.symptomEntry.deleteMany({ where: { userId } });
      await prisma.healthEvent.deleteMany({ where: { userId } });
      await prisma.sleepEntry.deleteMany({ where: { userId } });
      await prisma.activityEntry.deleteMany({ where: { userId } });
      await prisma.foodEntry.deleteMany({ where: { userId } });
      await prisma.hydrationEntry.deleteMany({ where: { userId } });
      await prisma.wellbeingCheckIn.deleteMany({ where: { userId } });
      await prisma.journalEntry.deleteMany({ where: { userId } });
      await prisma.bleedingDay.deleteMany({ where: { userId } });
      await prisma.medicalCondition.deleteMany({ where: { userId } });
      await prisma.reproductiveObservation.deleteMany({ where: { userId } });
      await prisma.cycleRecord.deleteMany({ where: { userId } });
      await prisma.healthProfile.deleteMany({ where: { userId } });
      for (const table of ['reproductiveHistory', 'pregnancy', 'contraceptionPeriod', 'allergy', 'familyHistoryEntry', 'lifestyleProfile', 'healthGoal'] as const) {
        await (prisma[table] as unknown as { deleteMany(args: unknown): Promise<unknown> }).deleteMany({ where: { userId } });
      }
    }
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await app?.close();
    }
  });

  it('covers every editable table in the registry', () => {
    expect(cases.map((item) => item.table).sort()).toEqual(EDITABLE_HEALTH_RECORD_TABLES.map((entry) => entry.table).sort());
    expect(Object.fromEntries(cases.map((item) => [item.table, item.routeKey]))).toEqual(
      Object.fromEntries(EDITABLE_HEALTH_RECORD_TABLES.map((entry) => [entry.table, entry.correction.routeKey])),
    );
  });

  describe.each(cases)('$table', (item) => {
    it('records exactly one immutable prior-state revision per edit and exposes the marker and history', async () => {
      const record = await item.create(owner.id);

      const updated = await request(app.getHttpServer())[record.method ?? 'patch'](record.url).set(bearer(owner.token)).send(item.body).expect(200);
      expect(updated.body).toMatchObject({ id: record.id, revision: 2, edited: true, corrected: false, lastCorrectedAt: null });

      const revisions = await prisma.recordRevision.findMany({ where: { recordTable: item.table, recordId: record.id } });
      expect(revisions).toHaveLength(1);
      expect(revisions[0]).toMatchObject({
        userId: owner.id,
        revision: 1,
        snapshotKind: 'PRIOR_STATE',
        actorKind: 'PATIENT',
        actorId: owner.id,
        workflow: 'PATIENT_API',
        reasonCode: 'USER_EDIT',
        note: null,
      });
      expect(revisions[0].changedFields).toContain(item.field);
      expect((revisions[0].snapshot as Record<string, unknown>)[item.field]).toEqual(item.before);
      expect((revisions[0].snapshot as Record<string, unknown>).revision).toBe(1);

      const history = await request(app.getHttpServer())
        .get(`/health/records/${item.routeKey}/${record.id}/revisions`)
        .set(bearer(owner.token))
        .expect(200);
      expect(history.body).toMatchObject({
        recordType: item.routeKey,
        recordId: record.id,
        revision: 2,
        edited: true,
        corrected: false,
        historyStartsAtMigration: false,
      });
      expect(history.body.revisions).toHaveLength(1);
      expect(history.body.revisions[0]).toMatchObject({ revision: 1, reasonCode: 'USER_EDIT', actorKind: 'PATIENT' });

      // Another account cannot read the history, and cannot tell it exists.
      const hidden = await request(app.getHttpServer())
        .get(`/health/records/${item.routeKey}/${record.id}/revisions`)
        .set(bearer(other.token))
        .expect(404);
      const unknown = await request(app.getHttpServer())
        .get(`/health/records/${item.routeKey}/missing-record/revisions`)
        .set(bearer(owner.token))
        .expect(404);
      expect(hidden.body.message).toBe(unknown.body.message);
    });

    it('removes the record and its history on deletion, keeping a content-free audit event', async () => {
      if (item.deleteExemption) {
        // The exemption is explicit: no delete route exists, and nothing is removed.
        const record = await item.create(owner.id);
        await request(app.getHttpServer())[record.method ?? 'patch'](record.url).set(bearer(owner.token)).send(item.body).expect(200);
        await request(app.getHttpServer()).delete(record.url).set(bearer(owner.token)).expect(404);
        expect(await prisma.recordRevision.count({ where: { recordId: record.id } })).toBe(1);
        expect(await prisma.auditEvent.count({ where: { resourceId: record.id, action: AuditAction.DELETE } })).toBe(0);
        return;
      }

      const record = await item.create(owner.id);
      await request(app.getHttpServer())[record.method ?? 'patch'](record.url).set(bearer(owner.token)).send(item.body).expect(200);
      expect(await prisma.recordRevision.count({ where: { recordId: record.id } })).toBe(1);

      await request(app.getHttpServer()).delete(record.url).set(bearer(owner.token)).expect(200);

      expect(await prisma.recordRevision.count({ where: { recordId: record.id } })).toBe(0);
      expect(await orphanRevisions()).toEqual([]);

      const deletion = await prisma.auditEvent.findFirst({ where: { resourceId: record.id, action: AuditAction.DELETE } });
      expect(deletion).not.toBeNull();
      const serialized = JSON.stringify(deletion!.metadata);
      for (const value of [item.before, ...Object.values(item.body)]) {
        if (typeof value === 'string') expect(serialized).not.toContain(value);
      }
    });
  });

  // HDF-026: the history is readable under the record's own permission scope, and only with it.
  it('lets a clinician read revision history only with an active share for the record\'s scope', async () => {
    const weight = await weightOf(owner.id);
    const condition = await prisma.medicalCondition.create({ data: { userId: owner.id, name: 'Asthma', ...patient } });
    await updateWithContext(asPatient(owner.id), weight.id, { value: 61 });

    const history = (path: string) =>
      request(app.getHttpServer()).get(path).set(bearer(other.token));
    const weightHistory = `/health/records/measurements/${weight.id}/revisions`;
    const conditionHistory = `/health/records/conditions/${condition.id}/revisions`;

    const share = await prisma.sharePermission.create({
      data: {
        ownerId: owner.id,
        recipientId: other.id,
        scopes: ['CONDITIONS'],
        purposeKey: 'CLINICAL_CARE',
        purposeDescription: 'E2E revision-history scope check',
        status: 'ACTIVE',
        grantedAt: new Date(),
        acceptedAt: new Date(),
      },
    });

    try {
      // Wrong scope: the measurement history stays hidden, indistinguishable from a missing record.
      const hidden = await history(weightHistory).expect(404);
      const missing = await history('/health/records/measurements/missing-record/revisions').expect(404);
      expect(hidden.body.message).toBe(missing.body.message);
      // The scope it does grant works.
      await history(conditionHistory).expect(200);

      await prisma.sharePermission.update({ where: { id: share.id }, data: { scopes: ['MEASUREMENTS'] } });
      const shared = await history(weightHistory).expect(200);
      expect(shared.body).toMatchObject({ recordId: weight.id, revision: 2, edited: true });
      expect(shared.body.revisions).toHaveLength(1);
      await history(conditionHistory).expect(404);

      // Revoked or expired shares grant nothing.
      await prisma.sharePermission.update({ where: { id: share.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      await history(weightHistory).expect(404);
      await prisma.sharePermission.update({ where: { id: share.id }, data: { expiresAt: null, status: 'REVOKED', revokedAt: new Date() } });
      await history(weightHistory).expect(404);
    } finally {
      await prisma.sharePermission.deleteMany({ where: { id: share.id } });
    }
  });

  it('never shows the history of an owner-only record (a goal) to a share, whatever its scopes (plan §5.1)', async () => {
    const goal = await prisma.healthGoal.create({ data: { userId: owner.id, goalKey: 'PLAN_PREGNANCY', status: 'ACTIVE', ...patient } });
    await request(app.getHttpServer()).patch(`/health/profile/me/goals/${goal.id}`).set(bearer(owner.token)).send({ status: 'ACHIEVED' }).expect(200);
    const path = `/health/records/goals/${goal.id}/revisions`;

    const own = await request(app.getHttpServer()).get(path).set(bearer(owner.token)).expect(200);
    expect(own.body.revisions).toHaveLength(1);

    const share = await prisma.sharePermission.create({
      data: {
        ownerId: owner.id,
        recipientId: other.id,
        scopes: Object.keys(PERMISSION_SCOPES),
        purposeKey: 'CLINICAL_CARE',
        purposeDescription: 'E2E owner-only revision-history check',
        status: 'ACTIVE',
        grantedAt: new Date(),
        acceptedAt: new Date(),
      },
    });
    try {
      const hidden = await request(app.getHttpServer()).get(path).set(bearer(other.token)).expect(404);
      const missing = await request(app.getHttpServer()).get('/health/records/goals/missing-record/revisions').set(bearer(other.token)).expect(404);
      expect(hidden.body.message).toBe(missing.body.message);
      expect(JSON.stringify(hidden.body)).not.toContain('PLAN_PREGNANCY');
    } finally {
      await prisma.sharePermission.deleteMany({ where: { id: share.id } });
    }
  });

  it('refuses unknown or non-editable record types', async () => {
    const prediction = await request(app.getHttpServer()).get('/health/records/cycle-predictions/x/revisions').set(bearer(owner.token)).expect(404);
    const table = await request(app.getHttpServer()).get('/health/records/Measurement/x/revisions').set(bearer(owner.token)).expect(404);
    expect(prediction.body.message).toBe(table.body.message);
  });

  it('labels a stated correction, keeps the latest correction time and never relabels a later edit', async () => {
    const weight = await weightOf(owner.id);

    const corrected = await request(app.getHttpServer())
      .patch(`/health/measurements/${weight.id}`)
      .set(bearer(owner.token))
      .send({ value: 62, revisionReason: 'USER_CORRECTION', revisionNote: 'Scale was not zeroed' })
      .expect(200);
    expect(corrected.body).toMatchObject({ revision: 2, edited: true, corrected: true });
    const correctedAt = corrected.body.lastCorrectedAt as string;
    expect(correctedAt).toEqual(expect.any(String));

    const edited = await request(app.getHttpServer())
      .patch(`/health/measurements/${weight.id}`)
      .set(bearer(owner.token))
      .send({ metadata: { context: 'after breakfast' } })
      .expect(200);
    expect(edited.body).toMatchObject({ revision: 3, corrected: true, lastCorrectedAt: correctedAt });

    const revisions = await prisma.recordRevision.findMany({ where: { recordId: weight.id }, orderBy: { revision: 'asc' } });
    expect(revisions.map((revision) => [revision.revision, revision.reasonCode, revision.note])).toEqual([
      [1, 'USER_CORRECTION', 'Scale was not zeroed'],
      [2, 'USER_EDIT', null],
    ]);
  });

  it('never labels a status change as a correction', async () => {
    const medication = await medicationOf(owner.id);

    const paused = await request(app.getHttpServer())
      .patch(`/health/medications/${medication.id}`)
      .set(bearer(owner.token))
      .send({ status: 'PAUSED' })
      .expect(200);
    expect(paused.body).toMatchObject({ revision: 2, edited: true, corrected: false, lastCorrectedAt: null });

    const condition = await prisma.medicalCondition.create({ data: { userId: owner.id, name: 'Anaemia', ...patient } });
    await request(app.getHttpServer())
      .patch(`/health/conditions/${condition.id}`)
      .set(bearer(owner.token))
      .send({ status: 'RESOLVED', resolvedAt: '2026-11-01T00:00:00.000Z' })
      .expect(200);

    const reasons = await prisma.recordRevision.findMany({
      where: { recordId: { in: [medication.id, condition.id] } },
      select: { reasonCode: true },
    });
    expect(reasons).toEqual([{ reasonCode: 'STATUS_CHANGE' }, { reasonCode: 'STATUS_CHANGE' }]);
  });

  it('creates no revision for a no-op edit', async () => {
    const condition = await prisma.medicalCondition.create({ data: { userId: owner.id, name: 'Asthma', ...patient } });

    const response = await request(app.getHttpServer())
      .patch(`/health/conditions/${condition.id}`)
      .set(bearer(owner.token))
      .send({ name: 'Asthma' })
      .expect(200);

    expect(response.body).toMatchObject({ revision: 1, edited: false, corrected: false });
    expect(await prisma.recordRevision.count({ where: { recordId: condition.id } })).toBe(0);
  });

  it('refuses edits by anyone but the owner through the API', async () => {
    const weight = await weightOf(owner.id);

    await request(app.getHttpServer())
      .patch(`/health/measurements/${weight.id}`)
      .set(bearer(other.token))
      .send({ value: 99 })
      .expect(404);

    expect(await prisma.measurement.findUniqueOrThrow({ where: { id: weight.id } })).toMatchObject({ revision: 1 });
  });

  describe('database guarantees', () => {
    it('refuses an update without a revision context', async () => {
      const weight = await weightOf(owner.id);
      await expectDbError(updateWithContext(null, weight.id, { value: 70 }), /Revision context required/);
    });

    it('refuses IMPORT and AI overwrites, impersonation and undeclared workflows', async () => {
      const weight = await weightOf(owner.id);
      const refusals: Array<[RevisionContext, RegExp]> = [
        [{ ...asPatient(owner.id), actorKind: 'IMPORT', actorId: 'import-job' }, /never overwrite/],
        [{ ...asPatient(owner.id), actorKind: 'AI', actorId: 'model' }, /never overwrite/],
        [asPatient(other.id), /only revise her own/],
        [{ ...asPatient(owner.id), actorKind: 'CLINICIAN' }, /Invalid revision context/],
        [{ ...asPatient(owner.id), workflow: 'BULK_FIX' }, /Invalid revision context/],
        [{ ...asPatient(owner.id), actorKind: 'SYSTEM', actorId: 'database', workflow: 'LINKED_RECORD_REMOVED', reasonCode: 'LINKED_RECORD_REMOVED' }, /Invalid revision context/],
      ];

      for (const [context, error] of refusals) {
        await expectDbError(updateWithContext(context, weight.id, { value: 70 }), error);
      }

      await expectDbError(
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('femme.revision_context', 'not json', true)`;
          await tx.measurement.update({ where: { id: weight.id }, data: { value: 70 } });
        }),
      /Invalid revision context/);

      expect(await prisma.measurement.findUniqueOrThrow({ where: { id: weight.id } })).toMatchObject({ revision: 1 });
      expect(await prisma.recordRevision.count({ where: { recordId: weight.id } })).toBe(0);
    });

    it('refuses ownership changes and direct writes to the revision columns', async () => {
      const weight = await weightOf(owner.id);
      await expectDbError(updateWithContext(asPatient(owner.id), weight.id, { userId: other.id }), /ownership cannot change/);
      await expectDbError(updateWithContext(asPatient(owner.id), weight.id, { revision: 5 }), /maintained by the database/);
      await expectDbError(updateWithContext(asPatient(owner.id), weight.id, { lastCorrectedAt: new Date() }), /maintained by the database/);
      await expectDbError(updateWithContext(asPatient(owner.id), weight.id, { revisionBaselineLegacy: true }), /maintained by the database/);
    });

    it('keeps the context transaction-local, so a pooled connection never reuses it', async () => {
      const weight = await weightOf(owner.id);
      await updateWithContext(asPatient(owner.id), weight.id, { value: 61 });

      for (let attempt = 0; attempt < 5; attempt += 1) {
        await expectDbError(prisma.measurement.update({ where: { id: weight.id }, data: { value: 70 + attempt } }), /Revision context required/);
      }

      const [setting] = await prisma.$queryRaw<Array<{ value: string | null }>>`SELECT current_setting('femme.revision_context', true) AS value`;
      expect(setting.value ?? '').toBe('');
    });

    it('makes revisions immutable: no update, no direct delete', async () => {
      const weight = await weightOf(owner.id);
      await updateWithContext(asPatient(owner.id), weight.id, { value: 61 });
      const [revision] = await prisma.recordRevision.findMany({ where: { recordId: weight.id } });

      await expectDbError(prisma.$executeRaw`UPDATE "RecordRevision" SET "note" = 'rewritten' WHERE "id" = ${revision.id}`, /append-only/);
      await expectDbError(prisma.$executeRaw`DELETE FROM "RecordRevision" WHERE "id" = ${revision.id}`, /append-only/);
      // Forged history is refused: only the capture trigger writes revisions.
      await expectDbError(
        prisma.$executeRaw`INSERT INTO "RecordRevision" ("id","recordTable","recordId","userId","revision","snapshotKind","snapshot","changedFields","actorKind","actorId","workflow","reasonCode")
          VALUES ('forged','Measurement',${weight.id},${owner.id},2,'PRIOR_STATE','{}','{}','PATIENT',${owner.id},'PATIENT_API','USER_EDIT')`,
      /written only by the revision trigger/);
      expect(await prisma.recordRevision.count({ where: { recordId: weight.id } })).toBe(1);

      // Removed only with the record.
      await prisma.measurement.delete({ where: { id: weight.id } });
      expect(await prisma.recordRevision.count({ where: { recordId: weight.id } })).toBe(0);
    });

    it('records a removed link as a system revision that keeps the removed link', async () => {
      const condition = await prisma.medicalCondition.create({ data: { userId: owner.id, name: 'Endometriosis', ...patient } });
      const symptom = await prisma.symptomEntry.create({
        data: { userId: owner.id, name: 'Pelvic pain', startedAt: new Date('2026-10-02T09:00:00Z'), conditionId: condition.id, ...patient },
      });

      await request(app.getHttpServer()).delete(`/health/conditions/${condition.id}`).set(bearer(owner.token)).expect(200);

      const after = await prisma.symptomEntry.findUniqueOrThrow({ where: { id: symptom.id } });
      expect(after).toMatchObject({ conditionId: null, revision: 2, lastCorrectedAt: null });

      const [revision] = await prisma.recordRevision.findMany({ where: { recordId: symptom.id } });
      expect(revision).toMatchObject({
        actorKind: 'SYSTEM',
        actorId: 'database',
        workflow: 'LINKED_RECORD_REMOVED',
        reasonCode: 'LINKED_RECORD_REMOVED',
        changedFields: ['conditionId'],
      });
      expect((revision.snapshot as { conditionId: string }).conditionId).toBe(condition.id);
    });

    it('removes revisions with the account', async () => {
      const account = await createVerifiedAccount(app, prisma);
      const weight = await weightOf(account.userId);
      await updateWithContext(asPatient(account.userId), weight.id, { value: 61 });
      expect(await prisma.recordRevision.count({ where: { userId: account.userId } })).toBe(1);

      await prisma.user.delete({ where: { id: account.userId } });

      expect(await prisma.recordRevision.count({ where: { userId: account.userId } })).toBe(0);
      expect(await orphanRevisions()).toEqual([]);
    });
  });

  describe('concurrency', () => {
    it('serialises concurrent edits into consecutive revisions with no duplicates', async () => {
      const weight = await weightOf(owner.id);

      const responses = await Promise.all(
        Array.from({ length: 6 }, (_, index) =>
          request(app.getHttpServer())
            .patch(`/health/measurements/${weight.id}`)
            .set(bearer(owner.token))
            .send({ value: 61 + index }),
        ),
      );
      expect(responses.map((response) => response.status)).toEqual(Array(6).fill(200));

      const revisions = await prisma.recordRevision.findMany({ where: { recordId: weight.id }, orderBy: { revision: 'asc' } });
      expect(revisions.map((revision) => revision.revision)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(await prisma.measurement.findUniqueOrThrow({ where: { id: weight.id } })).toMatchObject({ revision: 7 });

      // Each snapshot is the state the previous writer left: the chain is unbroken.
      const finalValue = Number((await prisma.measurement.findUniqueOrThrow({ where: { id: weight.id } })).value);
      const seen = revisions.map((revision) => Number((revision.snapshot as { value: unknown }).value));
      expect(new Set([...seen, finalValue]).size).toBe(7);
      expect(seen[0]).toBe(60);
    });

    it('lets exactly one of two writers with the same expected revision succeed', async () => {
      const weight = await weightOf(owner.id);

      const responses = await Promise.all(
        [62, 63].map((value) =>
          request(app.getHttpServer())
            .patch(`/health/measurements/${weight.id}`)
            .set(bearer(owner.token))
            .send({ value, expectedRevision: 1 }),
        ),
      );

      expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([200, 409]);
      expect(responses.find((response) => response.status === 409)!.body).toMatchObject({ error: 'REVISION_CONFLICT' });
      expect(await prisma.recordRevision.count({ where: { recordId: weight.id } })).toBe(1);
    });
  });
});
