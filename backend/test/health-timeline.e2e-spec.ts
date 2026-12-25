  import type { INestApplication } from '@nestjs/common';
  import request from 'supertest';

  import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
  } from 'vitest';

  import {
    BleedingIntensity,
    ConditionStatus,
    CyclePredictionType,
    DocumentObservationReviewAction,
    DocumentObservationReviewerRole,
    DocumentObservationStatus,
    DocumentStatus,
    DocumentType,
    ExtractionStatus,
    HealthEventType,
    MedicationDoseStatus,
    MedicationFrequencyType,
    MedicationStatus,
    MeasurementType,
    SharePermissionStatus,
    SymptomSeverity,
  } from '../src/generated/prisma/client.js';

  import { PrismaService } from '../src/database/prisma/prisma.service.js';
  import { createTestApp } from './helpers/create-test-app.js';
  import {
    extractVerificationToken,
    waitForVerificationEmail,
  } from './helpers/mailpit.js';
  import {
    createTestAccount,
    type TestAccount,
  } from './helpers/test-account.js';
import { WORKFLOW_PROVENANCE } from '../src/modules/health-records/provenance.js';
import { setRevisionContext } from '../src/modules/health-records/record-revision.js';

  interface TestUser {
    id: string;
    email: string;
    accessToken: string;
  }

  describe('Health Timeline PostgreSQL E2E', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let owner: TestUser;
    let doctor: TestUser;

    const accounts: TestAccount[] = [];

    function authorization(token: string) {
      return {
        Authorization: `Bearer ${token}`,
      };
    }

    async function createVerifiedUser(label: string): Promise<TestUser> {
      const account = createTestAccount();
      accounts.push(account);

      const registrationStartedAt = new Date();

      await request(app.getHttpServer())
        .post('/auth/register')
        .send(account)
        .expect(201);

      const email = await waitForVerificationEmail(
        account.email,
        registrationStartedAt,
      );

      const verificationToken = extractVerificationToken(email);

      await request(app.getHttpServer())
        .post('/auth/verify-email')
        .send({ token: verificationToken })
        .expect(201);

      const loginResponse = await request(app.getHttpServer())
        .post('/auth/login')
        .set('User-Agent', `FEMME-Health-Timeline-${label}`)
        .send(account)
        .expect(200);

      const user = await prisma.user.findUnique({
        where: { email: account.email },
        select: { id: true, email: true },
      });

      expect(user).not.toBeNull();

      return {
        id: user!.id,
        email: user!.email,
        accessToken: loginResponse.body.accessToken,
      };
    }

    async function cleanupUserData(userIds: string[]) {
      await prisma.laboratoryResult.deleteMany({
        where: { userId: { in: userIds } },
      });

      // Deleting the document cascades through extraction,
      // observations and observation-review history.
      await prisma.medicalDocument.deleteMany({
        where: { userId: { in: userIds } },
      });

      await prisma.medicationReaction.deleteMany({
        where: { userId: { in: userIds } },
      });

      await prisma.medicationDoseLog.deleteMany({
        where: { userId: { in: userIds } },
      });

      await prisma.medicationSchedule.deleteMany({
        where: { userId: { in: userIds } },
      });

      await prisma.medication.deleteMany({
        where: { userId: { in: userIds } },
      });

      await prisma.measurement.deleteMany({
        where: { userId: { in: userIds } },
      });

      await prisma.cyclePrediction.deleteMany({
        where: { userId: { in: userIds } },
      });
      await prisma.reproductiveObservation.deleteMany({
        where: { userId: { in: userIds } },
      });

      await prisma.cycleRecord.deleteMany({
        where: { userId: { in: userIds } },
      });

      await prisma.symptomEntry.deleteMany({
        where: { userId: { in: userIds } },
      });

      await prisma.healthEvent.deleteMany({
        where: { userId: { in: userIds } },
      });

      await prisma.medicalCondition.deleteMany({
        where: { userId: { in: userIds } },
      });
    }

    async function createClinicalTimelinePermission() {
      return prisma.sharePermission.create({
        data: {
          ownerId: owner.id,
          recipientId: doctor.id,
          scopes: ['HEALTH_TIMELINE'],
          purposeKey: 'CLINICAL_CARE',
          purposeDescription: 'Patient-authorized timeline E2E access',
          status: SharePermissionStatus.ACTIVE,
          grantedAt: new Date(),
          acceptedAt: new Date(),
        },
      });
    }

    async function seedAllDomains(userId: string) {
      const at = (day: number) =>
        new Date(Date.UTC(2026, 0, day, 10, 0, 0));

      const condition = await prisma.medicalCondition.create({
        data: {
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          userId,
          name: 'E2E PCOS condition',
          status: ConditionStatus.RESOLVED,
          diagnosedAt: at(1),
          resolvedAt: at(15),
        },
      });

      const healthEvent = await prisma.healthEvent.create({
        data: {
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          userId,
          conditionId: condition.id,
          type: HealthEventType.SYMPTOM,
          title: 'Timeline headache episode',
          description: 'Cross-domain E2E event',
          occurredAt: at(2),
        },
      });

      const symptom = await prisma.symptomEntry.create({
        data: {
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          userId,
          conditionId: condition.id,
          name: 'Headache',
          severity: SymptomSeverity.MODERATE,
          startedAt: at(3),
          endedAt: at(14),
        },
      });

      const cycle = await prisma.cycleRecord.create({
        data: {
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          userId,
          periodStart: at(4),
          periodEnd: at(6),
          bleedingIntensity: BleedingIntensity.MEDIUM,
        },
      });
      const reproductiveObservation =
      await prisma.reproductiveObservation.create({
        data: {
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          userId,
          cycleRecordId: cycle.id,
          type: 'BASAL_BODY_TEMPERATURE',
          observedOn: new Date(Date.UTC(2026, 0, 7)),
          numericValue: 36.5,
          temperatureUnit: 'CELSIUS',
          measurementMethod: 'ORAL',
        },
    });
      const predictionValues = Object.values(CyclePredictionType);

      if (predictionValues.length === 0) {
        throw new Error('CyclePredictionType has no values');
      }

      const prediction = await prisma.cyclePrediction.create({
        data: {
          ...WORKFLOW_PROVENANCE.systemCalculation,
          userId,
          cycleRecordId: cycle.id,
          type: predictionValues[0],
          predictedDate: at(5),
          algorithmVersion: 'timeline-e2e-v1',
        },
      });

      const medication = await prisma.medication.create({
        data: {
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          userId,
          conditionId: condition.id,
          name: 'E2E medication',
          strength: '500 mg',
          dosage: '1',
          frequency: 'Daily',
          prescribedAt: at(1),
          prescribedBy: 'E2E clinician',
          startedAt: at(2),
          endedAt: at(12),
          status: MedicationStatus.DISCONTINUED,
        },
      });

      const schedule = await prisma.medicationSchedule.create({
        data: {
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          userId,
          medicationId: medication.id,
          frequencyType: MedicationFrequencyType.DAILY,
          startsAt: at(2),
          endsAt: at(11),
          isActive: false,
          timesOfDay: ['08:00'],
          daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
        },
      });

      const dose = await prisma.medicationDoseLog.create({
        data: {
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          userId,
          medicationId: medication.id,
          scheduleId: schedule.id,
          status: MedicationDoseStatus.TAKEN,
          scheduledFor: at(6),
          takenAt: at(6),
          recordedAt: at(6),
        },
      });

      const reaction = await prisma.medicationReaction.create({
        data: {
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          userId,
          medicationId: medication.id,
          name: 'Nausea',
          description: 'E2E medication reaction',
          severity: SymptomSeverity.MILD,
          startedAt: at(7),
          endedAt: at(9),
        },
      });

      const measurement = await prisma.measurement.create({
        data: {
          ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          userId,
          type: MeasurementType.WEIGHT,
          value: 64.2,
          unit: 'kg',
          measuredAt: at(8),
        },
      });

      const document = await prisma.medicalDocument.create({
        data: {
          ...WORKFLOW_PROVENANCE.documentUpload,
          userId,
          type: DocumentType.LAB_REPORT,
          status: DocumentStatus.CONFIRMED,
          originalFilename: 'timeline-e2e-report.pdf',
          mimeType: 'application/pdf',
          fileSize: BigInt(128),
          storageKey: `timeline-e2e/${userId}/${Date.now()}.pdf`,
          documentDate: at(8),
          uploadedAt: at(10),
        },
      });

      const extraction = await prisma.documentExtraction.create({
        data: {
          documentId: document.id,
          status: ExtractionStatus.COMPLETED,
          processingVersion: 'timeline-e2e-v1',
          reviewedAt: at(11),
          reviewedBy: userId,
        },
      });

      const observation = await prisma.documentObservation.create({
        data: {
          extractionId: extraction.id,
          position: 0,
          originalTestName: 'Hemoglobin',
          originalValue: '13.5',
          originalUnit: 'g/dL',
          originalReferenceRange: '12.0 - 16.0',
          originalEvidence: 'Hemoglobin 13.5 g/dL',
          sourcePage: 1,
          reviewStatus: DocumentObservationStatus.USER_CONFIRMED,
          reviewedTestName: 'Hemoglobin',
          reviewedValue: '13.5',
          reviewedUnit: 'g/dL',
          reviewedReferenceRange: '12.0 - 16.0',
          reviewedById: userId,
          reviewedAt: at(11),
        },
      });

      const review = await prisma.documentObservationReview.create({
        data: {
          observationId: observation.id,
          actorId: userId,
          reviewerRole: DocumentObservationReviewerRole.PATIENT,
          action: DocumentObservationReviewAction.CONFIRMED,
          reviewedTestName: 'Hemoglobin',
          reviewedValue: '13.5',
          reviewedUnit: 'g/dL',
          reviewedReferenceRange: '12.0 - 16.0',
        },
      });

      const laboratoryResult = await prisma.laboratoryResult.create({
        data: {
          ...WORKFLOW_PROVENANCE.documentReviewConfirmation,
          userId,
          sourceDocumentId: document.id,
          sourceObservationId: observation.id,
          conditionId: condition.id,
          testName: 'Hemoglobin',
          value: '13.5',
          unit: 'g/dL',
          referenceRange: '12.0 - 16.0',
          collectedAt: at(9),
          reportedAt: at(10),
          source: 'AI_EXTRACTED',
          verification: 'USER_CONFIRMED',
        },
      });

      return {
        condition,
        healthEvent,
        symptom,
        cycle,
        prediction,
        medication,
        schedule,
        dose,
        reaction,
        measurement,
        document,
        reproductiveObservation,
        extraction,
        observation,
        review,
        laboratoryResult,
      };
    }

    beforeAll(async () => {
      app = await createTestApp();
      prisma = app.get(PrismaService);

      owner = await createVerifiedUser('owner');
      doctor = await createVerifiedUser('doctor');
    }, 120_000);

    beforeEach(async () => {
      await cleanupUserData([owner.id, doctor.id]);

      await prisma.sharePermission.deleteMany({
        where: {
          ownerId: owner.id,
          recipientId: doctor.id,
        },
      });
    });

    afterEach(async () => {
      await cleanupUserData([owner.id, doctor.id]);

      await prisma.sharePermission.deleteMany({
        where: {
          ownerId: owner.id,
          recipientId: doctor.id,
        },
      });
    });

    afterAll(async () => {
      try {
        if (prisma && owner && doctor) {
          await cleanupUserData([owner.id, doctor.id]);

          await prisma.user.deleteMany({
            where: {
              email: {
                in: accounts.map((account) => account.email),
              },
            },
          });
        }
      } finally {
        await app?.close();
      }
    });

    describe('GET /health/timeline', () => {
      it('aggregates records across all currently implemented health domains', async () => {
        const seeded = await seedAllDomains(owner.id);

        const response = await request(app.getHttpServer())
          .get('/health/timeline')
          .query({ includePredictions: 'true', limit: 100 })
          .set(authorization(owner.accessToken))
          .expect(200);

        const types = response.body.data.map(
          (item: { type: string }) => item.type,
        );

        expect(types).toEqual(
          expect.arrayContaining([
            'HEALTH_EVENT',
            'CONDITION',
            'SYMPTOM',
            'CYCLE_RECORD',
            'CYCLE_PREDICTION',
            'REPRODUCTIVE_OBSERVATION',
            'MEDICATION',
            'MEDICATION_ENDED',
            'MEDICATION_SCHEDULE',
            'MEDICATION_DOSE',
            'MEDICATION_REACTION',
            'MEASUREMENT',
            'LABORATORY_RESULT',
            'MEDICAL_DOCUMENT',
            'DOCUMENT_REVIEW',
          ]),
        );

        expect(types).toHaveLength(23);

        const lifecycleCases = [
          ['CONDITION_RESOLVED', 'RESOLVED_AT'],
          ['SYMPTOM_ENDED', 'ENDED_AT'],
          ['CYCLE_PERIOD_ENDED', 'PERIOD_END'],
          ['MEDICATION_PRESCRIBED', 'PRESCRIBED_AT'],
          ['MEDICATION_SCHEDULE_ENDED', 'PLANNED_SCHEDULE_END'],
          ['MEDICATION_REACTION_ENDED', 'ENDED_AT'],
          ['LABORATORY_RESULT_REPORTED', 'REPORTED_AT'],
          ['MEDICAL_DOCUMENT_DATE', 'DOCUMENT_DATE'],
        ] as const;

        for (const [type, dateBasis] of lifecycleCases) {
          const item = response.body.data.find(
            (entry: { type: string }) => entry.type === type,
          );

          expect(item, `Missing lifecycle event ${type}`).toBeDefined();
          expect(item.dateBasis).toBe(dateBasis);
        }

        const scheduleStart = response.body.data.find(
          (item: { type: string }) =>
            item.type === 'MEDICATION_SCHEDULE',
        );

        expect(scheduleStart.dateBasis).toBe('PLANNED_SCHEDULE_START');
        expect(scheduleStart.title).toBe(
          'Planned medication schedule start: E2E medication',
        );

        const scheduleEnd = response.body.data.find(
          (item: { type: string }) =>
            item.type === 'MEDICATION_SCHEDULE_ENDED',
        );

        expect(scheduleEnd.dateBasis).toBe('PLANNED_SCHEDULE_END');
        expect(scheduleEnd.title).toBe(
          'Planned medication schedule end: E2E medication',
        );

        const labItem = response.body.data.find(
          (item: { type: string }) =>
            item.type === 'LABORATORY_RESULT',
        );

        expect(labItem).toMatchObject({
          id: `LABORATORY_RESULT:${seeded.laboratoryResult.id}`,
          title: 'Hemoglobin',
          provenance: {
            sourceType: 'LaboratoryResult',
            sourceId: seeded.laboratoryResult.id,
            source: 'AI_EXTRACTED',
            verification: 'USER_CONFIRMED',
          },
          relationships: {
            conditionId: seeded.condition.id,
            documentId: seeded.document.id,
            observationId: seeded.observation.id,
          },
        });

        const predictionItem = response.body.data.find(
          (item: { type: string }) =>
            item.type === 'CYCLE_PREDICTION',
        );

        expect(predictionItem.dateBasis).toBe('PREDICTED_DATE');
  expect(predictionItem.datePrecision).toBe('DAY');
        const reproductiveItem = response.body.data.find(
    (item: { type: string }) =>
      item.type === 'REPRODUCTIVE_OBSERVATION',
  );

  expect(reproductiveItem).toMatchObject({
    id: `REPRODUCTIVE_OBSERVATION:${seeded.reproductiveObservation.id}`,
    type: 'REPRODUCTIVE_OBSERVATION',
    dateBasis: 'OBSERVED_ON',
    datePrecision: 'DAY',
    title: 'Basal body temperature recorded',
    provenance: {
      sourceType: 'ReproductiveObservation',
      sourceId: seeded.reproductiveObservation.id,
      source: 'USER_ENTERED',
      verification: 'UNVERIFIED',
    },
    relationships: {
      observationId: seeded.reproductiveObservation.id,
    },
  });

  // A civil date is never turned into an instant (M1.5 plan §4.3, §4.4, OD-6).
  expect(reproductiveItem.occurredAt).toBeNull();
  expect(reproductiveItem.date).toEqual({ value: '2026-01-07', precision: 'DAY' });
  expect(reproductiveItem.dateMatch).toBe('CERTAIN');
  expect(reproductiveItem.summary).toBeNull();
        const cycleStartItem = response.body.data.find(
    (item: { type: string }) => item.type === 'CYCLE_RECORD',
  );

  const cycleEndItem = response.body.data.find(
    (item: { type: string }) => item.type === 'CYCLE_PERIOD_ENDED',
  );

  expect(cycleStartItem.datePrecision).toBe('DAY');
  expect(cycleEndItem.datePrecision).toBe('DAY');

  const healthEventItem = response.body.data.find(
    (item: { type: string }) => item.type === 'HEALTH_EVENT',
  );

  expect(healthEventItem.datePrecision).toBe('DATETIME');
  
        const documentItem = response.body.data.find(
          (item: { type: string }) =>
            item.type === 'MEDICAL_DOCUMENT',
        );

        expect(documentItem.dateBasis).toBe('UPLOADED_AT');

        expect(response.body.pageInfo).toMatchObject({
          limit: 100,
          hasMore: false,
          nextCursor: null,
        });
      });


  it('does not expose medication details through cross-owner child-record links', async () => {
    const privateMedication = await prisma.medication.create({
      data: {
        ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        userId: doctor.id,
        name: 'PRIVATE_DOCTOR_MEDICATION_MUST_NOT_LEAK',
        status: MedicationStatus.ACTIVE,
      },
    });

    const startsAt = new Date('2026-05-01T08:00:00.000Z');
    const endsAt = new Date('2026-05-10T08:00:00.000Z');

    const schedule = await prisma.medicationSchedule.create({
      data: {
        ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        userId: owner.id,
        medicationId: privateMedication.id,
        frequencyType: MedicationFrequencyType.DAILY,
        startsAt,
        endsAt,
        timesOfDay: ['08:00'],
        daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
      },
    });

    const dose = await prisma.medicationDoseLog.create({
      data: {
        ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        userId: owner.id,
        medicationId: privateMedication.id,
        status: MedicationDoseStatus.TAKEN,
        scheduledFor: startsAt,
        takenAt: startsAt,
      },
    });

    const reaction = await prisma.medicationReaction.create({
      data: {
        ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        userId: owner.id,
        medicationId: privateMedication.id,
        name: 'Cross-owner reaction fixture',
        description: 'Security regression fixture',
        severity: SymptomSeverity.MILD,
        startedAt: startsAt,
        endedAt: endsAt,
      },
    });

    // Verify that the deliberately inconsistent relationships exist.
    expect(privateMedication.userId).toBe(doctor.id);
    expect(schedule.userId).toBe(owner.id);
    expect(schedule.medicationId).toBe(privateMedication.id);
    expect(dose.userId).toBe(owner.id);
    expect(dose.medicationId).toBe(privateMedication.id);
    expect(reaction.userId).toBe(owner.id);
    expect(reaction.medicationId).toBe(privateMedication.id);

    const response = await request(app.getHttpServer())
      .get('/health/timeline')
      .query({
        types: [
          'MEDICATION_SCHEDULE',
          'MEDICATION_SCHEDULE_ENDED',
          'MEDICATION_DOSE',
          'MEDICATION_REACTION',
          'MEDICATION_REACTION_ENDED',
        ].join(','),
      })
      .set(authorization(owner.accessToken))
      .expect(200);

    expect(response.body.data).toEqual([]);
    expect(JSON.stringify(response.body)).not.toContain(
      'PRIVATE_DOCTOR_MEDICATION_MUST_NOT_LEAK',
    );
  });


      it('excludes predictions by default and includes them only when requested', async () => {
        const predictionValues = Object.values(CyclePredictionType);

        await prisma.cyclePrediction.create({
          data: {
            ...WORKFLOW_PROVENANCE.systemCalculation,
            userId: owner.id,
            type: predictionValues[0],
            predictedDate: new Date('2026-03-10T10:00:00.000Z'),
          },
        });

        const defaultResponse = await request(app.getHttpServer())
          .get('/health/timeline')
          .set(authorization(owner.accessToken))
          .expect(200);

        expect(
          defaultResponse.body.data.some(
            (item: { type: string }) =>
              item.type === 'CYCLE_PREDICTION',
          ),
        ).toBe(false);

        const includedResponse = await request(app.getHttpServer())
          .get('/health/timeline')
          .query({ includePredictions: 'true' })
          .set(authorization(owner.accessToken))
          .expect(200);

        expect(
          includedResponse.body.data.some(
            (item: { type: string; dateBasis: string }) =>
              item.type === 'CYCLE_PREDICTION' &&
              item.dateBasis === 'PREDICTED_DATE',
          ),
        ).toBe(true);
      });

      it('supports stable cursor pagination across records with identical timestamps', async () => {
        const sameTime = new Date('2026-04-10T10:00:00.000Z');

        for (let index = 0; index < 7; index += 1) {
          await prisma.healthEvent.create({
            data: {
              ...WORKFLOW_PROVENANCE.patientStructuredEntry,
              userId: owner.id,
              type: HealthEventType.OTHER,
              title: `Pagination event ${index}`,
              occurredAt: sameTime,
            },
          });
        }

        const collected: Array<{ id: string }> = [];
        let cursor: string | null = null;

        do {
          const response: {
              body: {
                data: Array<{ id: string }>;
                pageInfo: { nextCursor: string | null };
              };
            } = await request(app.getHttpServer())
            .get('/health/timeline')
            .query({
              limit: 2,
              ...(cursor ? { cursor } : {}),
              types: 'HEALTH_EVENT',
            })
            .set(authorization(owner.accessToken))
            .expect(200);

          collected.push(...response.body.data);

          cursor = response.body.pageInfo.nextCursor;
        } while (cursor !== null);

        expect(collected).toHaveLength(7);
        expect(new Set(collected.map((item) => item.id)).size).toBe(7);
      });


      it('paginates across different domains sharing the same timestamp', async () => {
        const sameTime = new Date('2026-04-10T10:00:00.000Z');

        const event = await prisma.healthEvent.create({
          data: {
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
            userId: owner.id,
            type: HealthEventType.OTHER,
            title: 'Mixed pagination event',
            occurredAt: sameTime,
          },
        });

        const symptom = await prisma.symptomEntry.create({
          data: {
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
            userId: owner.id,
            name: 'Mixed pagination symptom',
            startedAt: sameTime,
          },
        });

        const cycle = await prisma.cycleRecord.create({
          data: {
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
            userId: owner.id,
            periodStart: sameTime,
          },
        });

        const measurement = await prisma.measurement.create({
          data: {
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
            userId: owner.id,
            type: MeasurementType.WEIGHT,
            value: 64,
            unit: 'kg',
            measuredAt: sameTime,
          },
        });

        const expectedIds = new Set([
          `HEALTH_EVENT:${event.id}`,
          `SYMPTOM:${symptom.id}`,
          `CYCLE_RECORD:${cycle.id}`,
          `MEASUREMENT:${measurement.id}`,
        ]);
        
        const collected: string[] = [];
        let cursor: string | null = null;

        do {
          const response: {
    status: number;
    body: {
      data: Array<{ id: string }>;
      pageInfo: {
        nextCursor: string | null;
        hasMore: boolean;
      };
    };
  } = await request(app.getHttpServer())
            .get('/health/timeline')
            .query({
              limit: 2,
              types: 'HEALTH_EVENT,SYMPTOM,CYCLE_RECORD,MEASUREMENT',
              ...(cursor ? { cursor } : {}),
            })
            .set(authorization(owner.accessToken))
            .expect(200);

          collected.push(
            ...response.body.data.map(
              (item: { id: string }) => item.id,
            ),
          );

          cursor = response.body.pageInfo.nextCursor;
        } while (cursor !== null);

        expect(collected).toHaveLength(4);
        expect(new Set(collected).size).toBe(4);
        expect(new Set(collected)).toEqual(expectedIds);
      });

      it('binds cursors to their owner and rejects modified signatures', async () => {
        await prisma.healthEvent.createMany({
          data: [
            {
              ...WORKFLOW_PROVENANCE.patientStructuredEntry,
              userId: owner.id,
              type: HealthEventType.OTHER,
              title: 'Owner cursor record one',
              occurredAt: new Date('2026-05-01T10:00:00.000Z'),
            },
            {
              ...WORKFLOW_PROVENANCE.patientStructuredEntry,
              userId: owner.id,
              type: HealthEventType.OTHER,
              title: 'Owner cursor record two',
              occurredAt: new Date('2026-05-02T10:00:00.000Z'),
            },
          ],
        });

        const firstPage = await request(app.getHttpServer())
          .get('/health/timeline')
          .query({
            limit: 1,
            types: 'HEALTH_EVENT',
          })
          .set(authorization(owner.accessToken))
          .expect(200);

        const cursor =
          firstPage.body.pageInfo.nextCursor as string;

        expect(cursor).toEqual(expect.any(String));

        // A cursor issued to the owner must not work for another account.
        await request(app.getHttpServer())
          .get('/health/timeline')
          .query({
            limit: 1,
            types: 'HEALTH_EVENT',
            cursor,
          })
          .set(authorization(doctor.accessToken))
          .expect(400);

        // Alter the signature while preserving the payload.
        const [payload, signature] = cursor.split('.');
        const replacement = signature[0] === 'A' ? 'B' : 'A';
        const tamperedCursor =
          `${payload}.${replacement}${signature.slice(1)}`;

        await request(app.getHttpServer())
          .get('/health/timeline')
          .query({
            limit: 1,
            types: 'HEALTH_EVENT',
            cursor: tamperedCursor,
          })
          .set(authorization(owner.accessToken))
          .expect(400);
      });


      it('paginates through 1,200 records without gaps or duplicates', async () => {
        const totalRecords = 1_200;
        const baseTime = Date.UTC(2025, 0, 1, 0, 0, 0);

        await prisma.healthEvent.createMany({
          data: Array.from({ length: totalRecords }, (_, index) => ({
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
            userId: owner.id,
            type: HealthEventType.OTHER,
            title: `Large timeline record ${index}`,
            occurredAt: new Date(baseTime + index * 1_000),
          })),
        });

        const collected = new Set<string>();
        let cursor: string | null = null;
        let pageCount = 0;
        let previousTimestamp = Number.POSITIVE_INFINITY;

        do {
          const response: {
    body: {
      data: Array<{
        id: string;
        type: string;
        occurredAt: string;
        provenance: { sourceId: string };
      }>;
      pageInfo: { nextCursor: string | null };
    };
  } = await request(app.getHttpServer())
            .get('/health/timeline')
            .query({
              limit: 100,
              types: 'HEALTH_EVENT',
              ...(cursor ? { cursor } : {}),
            })
            .set(authorization(owner.accessToken))
            .expect(200);

          pageCount += 1;

          for (const item of response.body.data as Array<{
            id: string;
            type: string;
            occurredAt: string;
            provenance: { sourceId: string };
          }>) {
            expect(item.type).toBe('HEALTH_EVENT');

            const timestamp = new Date(item.occurredAt).getTime();

            // The timeline is ordered newest first.
            expect(timestamp).toBeLessThanOrEqual(previousTimestamp);
            previousTimestamp = timestamp;

            expect(collected.has(item.id)).toBe(false);
            collected.add(item.id);

            expect(item.id).toBe(
              `HEALTH_EVENT:${item.provenance.sourceId}`,
            );
          }

          cursor = response.body.pageInfo.nextCursor;
        } while (cursor !== null);

        expect(collected.size).toBe(totalRecords);
        expect(pageCount).toBe(12);
      }, 30_000);

      // HDF-023: every timeline row shows its own record's class and channel. A schedule must not
      // inherit its medication's provenance (TD-44, acceptance review 2026-12-05).
      it('shows a medication schedule with its own provenance, not its medication', async () => {
        const medication = await prisma.medication.create({
          data: {
            userId: owner.id,
            name: 'Provenance check medication',
            source: 'USER_ENTERED',
            verification: 'CLINICIAN_CONFIRMED',
            inputChannel: 'QUICK_LOG',
          },
        });

        await prisma.medicationSchedule.create({
          data: {
            userId: owner.id,
            medicationId: medication.id,
            frequencyType: 'DAILY',
            timesOfDay: ['08:00'],
            startsAt: new Date('2026-08-01T00:00:00.000Z'),
            endsAt: new Date('2026-08-31T00:00:00.000Z'),
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
          },
        });

        const response = await request(app.getHttpServer())
          .get('/health/timeline')
          .query({ types: 'MEDICATION,MEDICATION_SCHEDULE,MEDICATION_SCHEDULE_ENDED', limit: 100 })
          .set(authorization(owner.accessToken))
          .expect(200);

        const byType = (type: string) =>
          response.body.data.find((item: { type: string; relationships: { medicationId?: string } }) =>
            item.type === type && item.relationships.medicationId === medication.id);

        expect(byType('MEDICATION').provenance).toMatchObject({
          informationClass: 'CLINICIAN_CONFIRMED',
          verification: 'CLINICIAN_CONFIRMED',
          inputChannel: 'QUICK_LOG',
        });

        for (const type of ['MEDICATION_SCHEDULE', 'MEDICATION_SCHEDULE_ENDED']) {
          expect(byType(type).provenance, type).toMatchObject({
            sourceType: 'MedicationSchedule',
            informationClass: 'USER_REPORTED',
            source: 'USER_ENTERED',
            verification: 'UNVERIFIED',
            inputChannel: 'FORM',
          });
        }
      });

      it('reflects source updates and deletions without maintaining duplicate timeline records', async () => {
        const originalDate = new Date('2026-07-01T10:00:00.000Z');

        const event = await prisma.healthEvent.create({
          data: {
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
            userId: owner.id,
            type: HealthEventType.OTHER,
            title: 'Original source event',
            occurredAt: originalDate,
          },
        });

        const initial = await request(app.getHttpServer())
          .get('/health/timeline')
          .query({ types: 'HEALTH_EVENT' })
          .set(authorization(owner.accessToken))
          .expect(200);

        expect(initial.body.data).toHaveLength(1);
        expect(initial.body.data[0]).toMatchObject({
          id: `HEALTH_EVENT:${event.id}`,
          title: 'Original source event',
        });

        const updatedDate = new Date('2026-07-02T10:00:00.000Z');

        // A patient edit, with the revision context the API sets (ADR-043).
        await prisma.$transaction(async (tx) => {
          await setRevisionContext(tx, {
            actorKind: 'PATIENT',
            actorId: owner.id,
            workflow: 'PATIENT_API',
            reasonCode: 'USER_EDIT',
            note: null,
          });
          await tx.healthEvent.update({
            where: { id: event.id },
            data: {
              title: 'Updated source event',
              occurredAt: updatedDate,
            },
          });
        });

        const afterUpdate = await request(app.getHttpServer())
          .get('/health/timeline')
          .query({ types: 'HEALTH_EVENT' })
          .set(authorization(owner.accessToken))
          .expect(200);

        expect(afterUpdate.body.data).toHaveLength(1);
        expect(afterUpdate.body.data[0]).toMatchObject({
          id: `HEALTH_EVENT:${event.id}`,
          title: 'Updated source event',
          occurredAt: updatedDate.toISOString(),
        });

        await prisma.healthEvent.delete({
          where: { id: event.id },
        });

        const afterDelete = await request(app.getHttpServer())
          .get('/health/timeline')
          .query({ types: 'HEALTH_EVENT' })
          .set(authorization(owner.accessToken))
          .expect(200);

        expect(afterDelete.body.data).toHaveLength(0);
      }, 30_000);

      it('applies type and date filters', async () => {
        await prisma.healthEvent.create({
          data: {
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
            userId: owner.id,
            type: HealthEventType.OTHER,
            title: 'Inside range event',
            occurredAt: new Date('2026-05-10T10:00:00.000Z'),
          },
        });

        await prisma.healthEvent.create({
          data: {
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
            userId: owner.id,
            type: HealthEventType.OTHER,
            title: 'Outside range event',
            occurredAt: new Date('2026-06-10T10:00:00.000Z'),
          },
        });

        await prisma.measurement.create({
          data: {
            ...WORKFLOW_PROVENANCE.patientStructuredEntry,
            userId: owner.id,
            type: MeasurementType.WEIGHT,
            value: 64,
            unit: 'kg',
            measuredAt: new Date('2026-05-15T10:00:00.000Z'),
          },
        });

        const response: {
    body: {
      data: Array<{
    id: string;
    title: string;
    type: string;
  }>;
      pageInfo: { nextCursor: string | null };
    };
  } = await request(app.getHttpServer())
          .get('/health/timeline')
          .query({
            from: '2026-05-01T00:00:00.000Z',
            to: '2026-05-31T23:59:59.999Z',
            types: 'HEALTH_EVENT',
          })
          .set(authorization(owner.accessToken))
          .expect(200);

        expect(response.body.data).toHaveLength(1);
        expect(response.body.data[0].title).toBe('Inside range event');
        expect(response.body.data[0].type).toBe('HEALTH_EVENT');
      });

      it('rejects invalid ranges, invalid event types and mismatched cursors', async () => {
        await request(app.getHttpServer())
          .get('/health/timeline')
          .query({
            from: '2026-06-01T00:00:00.000Z',
            to: '2026-05-01T00:00:00.000Z',
          })
          .set(authorization(owner.accessToken))
          .expect(400);

        await request(app.getHttpServer())
          .get('/health/timeline')
          .query({ types: 'NOT_A_TIMELINE_TYPE' })
          .set(authorization(owner.accessToken))
          .expect(400);

        await prisma.healthEvent.createMany({
          data: [
            {
              ...WORKFLOW_PROVENANCE.patientStructuredEntry,
              userId: owner.id,
              type: HealthEventType.OTHER,
              title: 'Cursor fixture one',
              occurredAt: new Date('2026-05-01T10:00:00.000Z'),
            },
            {
              ...WORKFLOW_PROVENANCE.patientStructuredEntry,
              userId: owner.id,
              type: HealthEventType.OTHER,
              title: 'Cursor fixture two',
              occurredAt: new Date('2026-05-02T10:00:00.000Z'),
            },
          ],
        });

        const firstPage = await request(app.getHttpServer())
          .get('/health/timeline')
          .query({
            limit: 1,
            types: 'HEALTH_EVENT',
          })
          .set(authorization(owner.accessToken))
          .expect(200);

        const nextCursor = firstPage.body.pageInfo.nextCursor as string;

        expect(nextCursor).toEqual(expect.any(String));
        expect(firstPage.body.pageInfo.hasMore).toBe(true);

        // A cursor must not be reused with different filters.
        await request(app.getHttpServer())
          .get('/health/timeline')
          .query({
            limit: 1,
            types: 'HEALTH_EVENT',
            from: '2026-01-01T00:00:00.000Z',
            cursor: nextCursor,
          })
          .set(authorization(owner.accessToken))
          .expect(400);

        // Malformed cursor must also be rejected.
        await request(app.getHttpServer())
          .get('/health/timeline')
          .query({
            limit: 1,
            types: 'HEALTH_EVENT',
            cursor: 'not-a-valid-cursor',
          })
          .set(authorization(owner.accessToken))
          .expect(400);
      });

      
it('returns only the authenticated user’s timeline, even when a clinician share exists', async () => {
  await prisma.healthEvent.create({
    data: {
      ...WORKFLOW_PROVENANCE.patientStructuredEntry,
      userId: owner.id,
      type: HealthEventType.OTHER,
      title: 'Owner private event',
      occurredAt: new Date('2026-01-01T10:00:00.000Z'),
    },
  });

  await prisma.healthEvent.create({
    data: {
      ...WORKFLOW_PROVENANCE.patientStructuredEntry,
      userId: doctor.id,
      type: HealthEventType.OTHER,
      title: 'Doctor own event',
      occurredAt: new Date('2026-01-02T10:00:00.000Z'),
    },
  });

  const ownerPrivateReproductiveObservation =
    await prisma.reproductiveObservation.create({
      data: {
        ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        userId: owner.id,
        type: 'OTHER',
        observedOn: new Date(Date.UTC(2026, 0, 3)),
        notes: 'PRIVATE_REPRODUCTIVE_OBSERVATION_E2E',
      },
    });

  await createClinicalTimelinePermission();

  const response = await request(app.getHttpServer())
    .get('/health/timeline')
    .set(authorization(doctor.accessToken))
    .expect(200);

  const titles = response.body.data.map(
    (item: { title: string }) => item.title,
  );

  expect(titles).toContain('Doctor own event');
  expect(titles).not.toContain('Owner private event');

  expect(
    response.body.data.some(
      (item: { provenance: { sourceId: string } }) =>
        item.provenance.sourceId ===
        ownerPrivateReproductiveObservation.id,
    ),
  ).toBe(false);

  expect(JSON.stringify(response.body)).not.toContain(
    'PRIVATE_REPRODUCTIVE_OBSERVATION_E2E',
  );
});


      it('rejects unauthenticated access', async () => {
        await request(app.getHttpServer())
          .get('/health/timeline')
          .expect(401);
      });

      it('returns a valid empty timeline for a user without records', async () => {
        const response = await request(app.getHttpServer())
          .get('/health/timeline')
          .set(authorization(doctor.accessToken))
          .expect(200);

        expect(response.body).toMatchObject({
          data: [],
          pageInfo: {
            hasMore: false,
            nextCursor: null,
          },
        });
        const ownerPrivateReproductiveObservation =
    await prisma.reproductiveObservation.create({
      data: {
        ...WORKFLOW_PROVENANCE.patientStructuredEntry,
        userId: owner.id,
        type: 'OTHER',
        observedOn: new Date(Date.UTC(2026, 0, 3)),
        notes: 'PRIVATE_REPRODUCTIVE_OBSERVATION_E2E',
      },
    });
    
      });
    });
  });
