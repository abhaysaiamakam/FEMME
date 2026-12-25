import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import type { INestApplication } from '@nestjs/common';

import type { PrismaService } from '../../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../../src/modules/health-records/provenance.js';
import { LocalPrivateStorageService } from '../../src/modules/private-storage/local-private-storage.service.js';
import { registerTestStaff } from './staff-cleanup.js';

/**
 * M2.7: one synthetic row of hers in **every** table that her export must contain, written directly. `tag` marks her
 * free text, so a test can tell whose values it is looking at.
 */
export async function seedEveryTable(app: INestApplication, prisma: PrismaService, userId: string, otherUserId: string, tag: string, options: { relations?: boolean } = {}) {
  const relations = options.relations ?? true;
  const p = WORKFLOW_PROVENANCE.patientStructuredEntry;
  const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
  const at = new Date('2026-03-10T08:00:00.000Z');
  type Create = { create(args: { data: object }): Promise<Record<string, any>> };
  const db = prisma as unknown as Record<string, Create>;
  const make = (model: string, data: object) => db[model].create({ data: { userId, ...data } });
  const record = (model: string, data: object) => make(model, { ...p, ...data });

  await record('healthProfile', {});
  // Only its migration may write legacy data; the test lifts that guard for its one synthetic row (test database only).
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`ALTER TABLE "ProfileLegacyData" DISABLE TRIGGER USER`),
    prisma.$executeRawUnsafe(`INSERT INTO "ProfileLegacyData" ("id","userId","sourceColumn","originalJson","valueKind","contentSha256","hashScheme") VALUES ('pld${randomUUID().slice(0, 12)}','${userId}','FAMILY_HISTORY','{"note":"${tag}"}','object',encode(sha256(convert_to(('{"note":"${tag}"}'::jsonb)::text, 'UTF8')), 'hex'),'sha256:pg-jsonb-text:v1')`),
    prisma.$executeRawUnsafe(`ALTER TABLE "ProfileLegacyData" ENABLE TRIGGER USER`),
  ]);
  await make('userPreferences', { timeZone: 'Asia/Kolkata', language: 'en' });
  await make('behaviourSetting', { platform: 'ANDROID', signals: ['SCREEN_MINUTES'] });
  await make('behaviourDay', { day: day('2026-03-12'), signal: 'SCREEN_MINUTES', value: 120, platform: 'ANDROID' });
  await make('notificationPreference', { category: 'REMINDERS', channel: 'EMAIL', enabled: true });
  await make('notificationSettings', {});
  await make('knownDevice', { signatureHash: 'f'.repeat(64) });
  await make('notificationCategoryControl', { category: 'REMINDERS', paused: true });
  const notice = await make('notification', { category: 'REMINDERS', type: 'synthetic.notice', subjectRef: 'synthetic', dedupeKey: `synthetic-${randomUUID()}`, templateVersion: 1, dueAt: new Date() });
  await make('notificationDelivery', { notificationId: notice.id, channel: 'IN_APP' });
  await make('onboardingState', { catalogueVersion: '1' });
  await make('journeySelection', { journeyKey: 'general', state: 'INTERESTED', catalogueVersion: '1' });
  await make('onboardingStepControl', { stepKey: 'synthetic.step', control: 'SKIPPED' });
  await make('moduleSelection', { moduleKey: 'synthetic-module', state: 'ENABLED' });
  await make('preferenceEntry', { key: 'input.preferred', value: 'QUICK', origin: 'EXPLICIT', status: 'ACTIVE', source: 'SET_BY_HER', registryVersion: 'v1' });
  await make('preferenceChange', { key: 'input.preferred', kind: 'SET' });
  await make('engagementDay', { day: day('2026-03-10'), kind: 'FEATURE_OPENED', key: 'today', count: 2 });
  await make('adaptationFeedback', { changeId: `syn-${randomUUID()}`, key: 'input.preferred', verdict: 'HELPFUL' });
  await make('adaptationOutcome', { changeId: `syn-${randomUUID()}`, key: 'input.preferred', how: 'SET_BY_HER', appliedOn: day('2026-03-11') });
  const proactiveItem = await make('proactiveObservation', { kind: 'NOTICE_CHANGE', subjectKey: 'synthetic', threadKey: 'synthetic', supportClass: 'FINDING_RESULT', support: [{ type: 'FINDING', id: 'synthetic-finding' }], whyCode: 'FINDING_CHANGE', reasonCodes: ['STRONG_SUPPORT'], templateKey: 'NOTICE_CHANGE', params: { days: 14, n: 7, topic: 'CYCLE' }, language: 'en', policyVersion: 'proactive-policy/1', dedupeKey: `syn-${randomUUID()}`, validUntil: new Date('2027-01-01T00:00:00.000Z') });
  // her kept report, in private storage (M9.3)
  const reportStored = await app.get(LocalPrivateStorageService).storeReport(Readable.from([Buffer.from(`%PDF-1.4 synthetic report ${randomUUID()}\n%%EOF\n`)]));
  const reportDraft = await make('reportDraft', { purpose: 'APPOINTMENT', status: 'READY', selection: { sections: ['FIRST_PAGE'] }, modelHash: 'a'.repeat(64), approvedHash: 'a'.repeat(64), approvedAt: new Date('2026-03-12T00:00:00.000Z'), expiresAt: new Date('2027-01-01T00:00:00.000Z') });
  await make('reportArtefact', { draftId: reportDraft.id, modelHash: 'a'.repeat(64), pdfSha256: 'b'.repeat(64), sizeBytes: 1000, pageCount: 1, language: 'en', storageKey: reportStored.storageKey, purpose: 'APPOINTMENT' });
  await make('proactiveKindStat', { kind: 'NOTICE_CHANGE', shown: 1 });
  await make('proactiveDecision', { day: day('2026-03-12'), kind: 'NOTICE_CHANGE', outcome: 'CREATED', reasons: ['STRONG_SUPPORT'], policyVersion: 'proactive-policy/1', observationId: proactiveItem.id });
  await make('personalisationControl', { collectionPaused: false });

  // a date known only to the month, and a spreadsheet formula in free text
  const condition = await record('medicalCondition', { name: `=cmd|' /C calc'!A0 ${tag}`, diagnosedOn: day('2020-05-01'), diagnosedPrecision: 'MONTH' });
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('femme.revision_context', ${JSON.stringify({ actorKind: 'PATIENT', actorId: userId, workflow: 'PATIENT_API', reasonCode: 'USER_EDIT' })}, true)`;
    await tx.medicalCondition.update({ where: { id: condition.id }, data: { name: `+SUM(1) ${tag}`, status: 'ACTIVE', description: 'changed' } });
  });
  await record('healthEvent', { type: 'APPOINTMENT', title: `event ${tag}`, occurredOn: day('2024-01-01'), occurredPrecision: 'YEAR' });
  const kept = await record('symptomEntry', { name: `symptom ${tag}`, startedOn: day('2026-03-10'), startedPrecision: 'DAY' });
  const aside = await record('symptomEntry', { name: `symptom ${tag}`, startedOn: day('2026-03-10'), startedPrecision: 'DAY' });
  const cycle = await record('cycleRecord', { periodStart: day('2026-03-01'), cycleNotes: tag });
  await record('bleedingDay', { day: day('2026-03-01'), intensity: 'LIGHT' });
  await make('safetyNotice', { recordKind: 'SYMPTOM', recordId: kept.id, ruleKey: 'synthetic-rule', ruleVersion: 1, level: 'SAME_DAY' });
  await record('reproductiveObservation', { type: 'SPOTTING', observedOn: day('2026-03-12'), valueCode: 'PRESENT' });
  await record('reproductiveHistory', { menarcheAgeYears: 12 });
  const endedPregnancy = await record('pregnancy', { status: 'ENDED' });
  await record('pregnancyBodyChange', { pregnancyId: endedPregnancy.id, day: day('2025-07-02'), category: 'ENERGY', note: `body ${tag}` });
  await record('pregnancyMilestone', { pregnancyId: endedPregnancy.id, title: `milestone ${tag}`, day: day('2025-07-01') });
  await record('pregnancyDating', { pregnancyId: endedPregnancy.id, basis: 'LAST_PERIOD', basisDate: day('2025-06-01') });
  // H3: the tools of a pregnancy and the feeding log
  await record('appointment', { pregnancyId: endedPregnancy.id, kind: 'ANTENATAL', title: `visit ${tag}`, day: day('2025-06-20') });
  await record('movementSession', { pregnancyId: endedPregnancy.id, startedAt: at, endedAt: new Date(at.getTime() + 600_000), movements: 10 });
  await record('contraction', { pregnancyId: endedPregnancy.id, startedAt: at, endedAt: new Date(at.getTime() + 60_000) });
  const visit = await record('appointment', { kind: 'OTHER', title: `second visit ${tag}`, day: day('2025-06-21') });
  await record('appointmentNote', { appointmentId: visit.id, kind: 'QUESTION', text: `question ${tag}` });
  await record('planItem', { pregnancyId: endedPregnancy.id, kind: 'CHECKLIST', section: 'Bag', text: `bag ${tag}` });
  await record('feedingEntry', { pregnancyId: endedPregnancy.id, kind: 'BREAST', day: day('2025-07-03'), side: 'LEFT', durationMinutes: 10, note: `feed ${tag}` });
  await record('contraceptionPeriod', { method: 'COMBINED_PILL', startedPrecision: 'UNKNOWN', isCurrent: true });
  await record('allergy', { substance: `substance ${tag}`, category: 'FOOD', assertion: 'SUSPECTED' });
  await record('familyHistoryEntry', { relative: 'MOTHER', conditionText: tag });
  await record('lifestyleProfile', { occupationNote: tag });
  await record('healthGoal', { goalKey: 'TRACK_SYMPTOMS', status: 'ACTIVE' });
  await record('profileSectionAssertion', { section: 'MEDICAL_HISTORY', kind: 'PREFER_NOT_TO_SAY' });
  const medication = await record('medication', { name: `medicine ${tag}` });
  const schedule = await record('medicationSchedule', { medicationId: medication.id, frequencyType: 'DAILY', startsAt: at });
  await make('checkInSchedule', { kind: 'WELLBEING', frequency: 'DAILY', daysOfWeek: [], timeOfDay: '09:00', timezone: 'Asia/Kolkata', startsOn: at }).then(async (checkIn) => {
    await make('checkInOccurrence', { scheduleId: checkIn.id, scheduledFor: at });
  });
  await make('checkInPreference', {});
  await make('medicationReminderPreference', {});
  await make('medicationReminderSetting', { medicationId: medication.id, enabled: false, leadMinutes: 10 });
  await make('medicationReminder', { medicationId: medication.id, scheduleId: schedule.id, scheduledFor: at, remindAt: at });
  await record('medicationDoseLog', { medicationId: medication.id, status: 'SKIPPED' });
  const episode = await record('migraineEpisode', { symptomEntryId: kept.id, listsVersion: 1 });
  const taken = await record('medicationDoseLog', { medicationId: medication.id, status: 'TAKEN' });
  const painDetail = await record('painDetail', { symptomEntryId: aside.id, listsVersion: 1 });
  const painDose = await record('medicationDoseLog', { medicationId: medication.id, status: 'TAKEN' });
  await record('painDetailMedicine', { painDetailId: painDetail.id, doseLogId: painDose.id });
  await record('tryingPeriod', { startedOn: day('2026-02-01') });
  await record('lifeStageEntry', { stage: 'TRACKING', position: 1 });
  await record('pregnancyTest', { day: day('2026-03-10'), result: 'NEGATIVE' });
  await record('attemptDay', { day: day('2026-03-01') });
  await make('fertilityLogSetting', {});
  await record('pmddDay', { day: day('2026-03-10') });
  await record('skinHairDetail', { symptomEntryId: kept.id, areas: ['FACE'], listsVersion: 1 });
  await record('migraineEpisodeMedicine', { episodeId: episode.id, doseLogId: taken.id });
  await record('medicationReaction', { medicationId: medication.id, name: `reaction ${tag}`, startedAt: at, startedPrecision: 'DATETIME', startedTimeZoneSource: 'NOT_CAPTURED' });
  await record('measurement', { type: 'WEIGHT', value: '60.1234', unit: 'kg', unitCode: 'kg', unitMapping: 'EXACT', measuredAt: at, measuredPrecision: 'DATETIME', measuredTimeZoneSource: 'NOT_CAPTURED' });
  await record('sleepEntry', { quality: 'GOOD', startedAt: at, startedPrecision: 'DATETIME', startedTimeZoneSource: 'NOT_CAPTURED' });
  await record('activityEntry', { name: `activity ${tag}`, termMapping: 'UNMAPPED', startedAt: at, startedPrecision: 'DATETIME', startedTimeZoneSource: 'NOT_CAPTURED' });
  await record('foodEntry', { mealType: 'LUNCH', description: tag, occurredAt: at, occurredPrecision: 'DATETIME', occurredTimeZoneSource: 'NOT_CAPTURED' });
  await record('hydrationEntry', { amount: '250', unit: 'mL', unitCode: 'mL', unitMapping: 'EXACT', occurredAt: at, occurredPrecision: 'DATETIME', occurredTimeZoneSource: 'NOT_CAPTURED' });
  await record('wellbeingCheckIn', { kind: 'MOOD', rating: 3, occurredAt: at, occurredPrecision: 'DATETIME', occurredTimeZoneSource: 'NOT_CAPTURED' });
  await record('journalEntry', { content: `journal ${tag}`, occurredAt: at, occurredPrecision: 'DATETIME', occurredTimeZoneSource: 'NOT_CAPTURED' });

  // a record set aside as a duplicate, with the decision that did it
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('femme.revision_context', ${JSON.stringify({ actorKind: 'PATIENT', actorId: userId, workflow: 'PATIENT_API', reasonCode: 'STATUS_CHANGE' })}, true)`;
    await tx.symptomEntry.update({ where: { id: aside.id }, data: { duplicateOfId: kept.id } });
  });
  const [firstId, secondId] = [kept.id as string, aside.id as string].sort((a, b) => (a < b ? -1 : 1));
  await make('duplicateDecision', { actorId: userId, recordType: 'SYMPTOM', firstId, secondId, keptId: kept.id, choice: 'SAME_THING', firstVersion: 1, secondVersion: 1 });

  // her original document, in private storage
  const storage = app.get(LocalPrivateStorageService);
  const bytes = Buffer.from(`%PDF-1.4 synthetic ${tag}\n${'x'.repeat(5000)}\n%%EOF\n`);
  const staged = join(tmpdir(), `femme-seed-${randomUUID()}.pdf`);
  await writeFile(staged, bytes);
  const stored = await storage.store(staged, 'application/pdf');
  const document = await make('medicalDocument', { ...WORKFLOW_PROVENANCE.documentUpload, type: 'LAB_REPORT', originalFilename: `report-${tag}.pdf`, mimeType: 'application/pdf', fileSize: BigInt(stored.size), storageKey: stored.storageKey, checksum: stored.checksum });
  // her AI choices and a conversation (M13.1)
  await make('aiSetting', { retention: 'DAYS_90', memoryEnabled: true, categoriesChosen: true, categories: ['REPRODUCTIVE', 'LIFESTYLE'] });
  await make('aiMemoryItem', { kind: 'PREFERENCE', text: `Keep answers short ${tag}` });
  const conversation = await make('aiConversation', { title: `chat ${tag}` });
  const answer = await make('aiMessage', { conversationId: conversation.id, role: 'ASSISTANT', content: `answer ${tag}` });
  await make('aiMessageFeedback', { messageId: answer.id, rating: 'HELPFUL' });
  const said = await make('aiMessage', { conversationId: conversation.id, role: 'USER', content: `question ${tag}` });
  await make('aiRecordDraft', { conversationId: conversation.id, sourceMessageId: said.id, kind: 'SYMPTOM', fields: { name: 'headache', startedDay: '2026-12-18' }, quotes: { name: 'headache' }, missing: [], expiresAt: new Date(Date.now() + 3_600_000) });
  await make('aiTrace', { conversationId: conversation.id, requestId: randomUUID(), intent: 'GENERAL', totalMs: 12, needs: ['CONDITIONS'], used: ['CONDITIONS'], leftOut: [], steps: [{ step: 'retrieve', outcome: 'OK', count: 1, ms: 5 }], factRefs: [], findingsDropped: [], layersDropped: [], coverage: [], rules: [] });
  // a photograph she kept in a pregnancy, also in private storage
  const photoStaged = join(tmpdir(), `femme-seed-${randomUUID()}.jpg`);
  await writeFile(photoStaged, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9, ...Buffer.from(tag)]));
  const photo = await storage.store(photoStaged, 'image/jpeg');
  const photoRow = await record('pregnancyPhoto', { pregnancyId: endedPregnancy.id, day: day('2025-07-03'), caption: `photo ${tag}`, storageKey: photo.storageKey, mimeType: 'image/jpeg', fileSize: photo.size, checksum: photo.checksum });
  await make('labFollowUpReminder', { documentId: document.id, dueAt: at });
  await make('documentEvent', { documentId: document.id, kind: 'UPLOADED', occurredAt: at });
  const filing = await make('documentTag', { kind: 'CUSTOM', label: `label ${tag}`, valueKey: `label ${tag}`.toLowerCase() });
  await make('documentTagLink', { documentId: document.id, tagId: filing.id });
  await make('documentConditionMention', { documentId: document.id, extractionId: `synthetic-${tag}`, conditionCode: 'PCOS', sentence: 'Diagnosis: PCOS', sourcePage: 1, rulesVersion: 'condition-mentions/1' });
  await make('fertilityDocument', { documentId: document.id, aboutPartner: false });
  await make('conditionPromptRefusal', { conditionCode: 'PMDD' });
  const extraction = await db.documentExtraction.create({ data: { documentId: document.id, status: 'COMPLETED' } });
  const observation = await db.documentObservation.create({ data: { extractionId: extraction.id, position: 0, originalTestName: tag, originalValue: '2', originalEvidence: tag, sourcePage: 1, reviewedById: userId } });
  await db.documentObservationReview.create({ data: { observationId: observation.id, reviewerRole: 'PATIENT', action: 'CONFIRMED', actorId: userId } });
  await record('laboratoryResult', { testName: `test ${tag}`, value: '2.10000', unit: 'x', collectedOn: day('2026-03-01'), collectedPrecision: 'DAY' });

  await make('cyclePrediction', { source: 'SYSTEM_GENERATED', verification: 'UNVERIFIED', inputChannel: 'SYSTEM', type: 'NEXT_PERIOD', predictedDate: day('2026-04-01'), cycleRecordId: cycle.id });

  // a finding with the record it read and an approved synthetic rule
  const short = randomUUID().replace(/-/g, '').slice(0, 12);
  const [author, reviewer] = [`m27a${short}`, `m27r${short}`];
  for (const id of [author, reviewer]) {
    await prisma.$executeRawUnsafe(`INSERT INTO "StaffAccount" ("id","email","displayName","status","updatedAt") VALUES ('${id}','${id}@export.test','Synthetic','ACTIVE',NOW())`);
    registerTestStaff(id);
  }
  const ruleKey = `synthetic-export-rule-${short}`;
  await prisma.$executeRawUnsafe(`
    INSERT INTO "EvidenceSource" ("id","type","title","publisher","publicationYear","createdById","updatedAt","reliability","relevance","applicability","assessedById","assessedAt","nextAssessmentDue")
      VALUES ('src${short}','CLINICAL_GUIDELINE','Synthetic source','Synthetic publisher',2024,'${reviewer}',NOW(),'HIGH','MODERATE','Synthetic','${reviewer}',NOW(),CURRENT_DATE + 365);
    INSERT INTO "RuleDefinition" ("id","key","kind","createdById") VALUES ('def${short}','${ruleKey}','CALCULATION_METHOD','${author}');
    INSERT INTO "RuleVersion" ("id","ruleDefinitionId","number","healthDomains","analyticalPurpose","requiredInputs","method","rationale","limitations","authorId","updatedAt")
      VALUES ('ver${short}','def${short}',1,ARRAY['synthetic-domain']::text[],'Synthetic',ARRAY['synthetic.input']::text[],'Synthetic','Synthetic','Synthetic','${author}',NOW());
    INSERT INTO "RuleVersionEvidence" ("ruleVersionId","evidenceSourceId") VALUES ('ver${short}','src${short}');
    UPDATE "RuleVersion" SET "status"='IN_REVIEW' WHERE "id"='ver${short}';
    UPDATE "RuleVersion" SET "status"='APPROVED',"reviewerId"='${reviewer}',"approvedAt"=NOW(),"effectiveFrom"=NOW(),"lastReviewedOn"=CURRENT_DATE,"nextReviewDueOn"=CURRENT_DATE + 180 WHERE "id"='ver${short}';
  `);
  const findingId = `fnd${short}`;
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`INSERT INTO "Finding" ("id","userId","analysisKey","analysisVersion","findingType","subjectKey","contentClass","outcome","insufficientReasons","result","dataQuality","missingInformation","limitations","uncertainty","inputHash","declaredInputs","declaredPins","consentPurpose")
      VALUES ('${findingId}','${userId}','synthetic-export',1,'t','','VALIDATED_CALCULATION','RESULT','{}','{}','{}','{}','{x}','{}',repeat('a',64),1,1,'CYCLE_PREDICTION')`),
    prisma.$executeRawUnsafe(`INSERT INTO "FindingInput" ("id","findingId","userId","recordTable","wholeTable","observedFingerprint") VALUES ('i${short}','${findingId}','${userId}','CycleRecord',true,"femme_finding_table_fingerprint"('${userId}','CycleRecord'))`),
    prisma.$executeRawUnsafe(`INSERT INTO "FindingRulePin" ("id","findingId","ruleVersionId") VALUES ('p${short}','${findingId}','ver${short}')`),
    prisma.$executeRawUnsafe(`INSERT INTO "FindingEvidenceSet" ("id","findingId","userId","evaluationDate","declaredRows") VALUES ('es${short}','${findingId}','${userId}','2026-03-10',1)`),
    prisma.$executeRawUnsafe(`INSERT INTO "FindingEvidence" ("id","findingId","userId","recordTable","recordId","role","reason") VALUES ('ev${short}','${findingId}','${userId}','CycleRecord','synthetic','LEFT_OUT','SYNTHETIC')`),
    prisma.$executeRawUnsafe(`INSERT INTO "LoggingReminder" ("id","userId","relationshipKey","timeOfDay","updatedAt") VALUES ('lr${short}','${userId}','synthetic-relationship','09:00',now())`),
    prisma.$executeRawUnsafe(`INSERT INTO "PeriodsStoppedStatement" ("id","userId","lastPeriodOn","updatedAt","source","verification","inputChannel") VALUES ('ps${short}','${userId}','2024-01-01',now(),'USER_ENTERED','UNVERIFIED','FORM')`),
    prisma.$executeRawUnsafe(`INSERT INTO "NoHormonalMedicinesStatement" ("id","userId","updatedAt","source","verification","inputChannel") VALUES ('nh${short}','${userId}',now(),'USER_ENTERED','UNVERIFIED','FORM')`),
    prisma.$executeRawUnsafe(`INSERT INTO "PatternSearchSetting" ("id","userId") VALUES ('pt${short}','${userId}')`),
    prisma.$executeRawUnsafe(`INSERT INTO "FindingDeletionGeneration" ("id","userId","analysisKey","generation","updatedAt") VALUES ('dg${short}','${userId}','synthetic-export',1,now())`),
  ]);

  const policy = await db.consentPolicy.create({ data: { type: 'AI_PROCESSING', purposeKey: `SYNTHETIC_${short}`, version: '1', title: 'Synthetic', summary: 'Test only.', policyText: 'Test only.', status: 'ACTIVE', effectiveAt: new Date(Date.now() - 1000) } });
  await make('healthConsent', { policyId: policy.id, type: 'AI_PROCESSING', status: 'GRANTED', purposeKey: policy.purposeKey, policyVersion: '1', decidedById: userId, grantedAt: new Date() });

  // access she gave and access she received, and her access history (only for the account under test)
  if (relations) {
  const share = { scopes: ['MEASUREMENTS'], purposeKey: 'CLINICAL_CARE', status: 'ACTIVE', grantedAt: new Date(), acceptedAt: new Date() };
  await db.sharePermission.create({ data: { ownerId: userId, recipientId: otherUserId, purposeDescription: `given ${tag}`, ...share } });
  await db.sharePermission.create({ data: { ownerId: otherUserId, recipientId: userId, purposeDescription: 'OTHERPERSONWORDS', ...share } });

  // her access history: her own action, another user reading hers, and her reading another's
  const audit = (data: object) => db.auditEvent.create({ data: { action: 'ACCESS_GRANTED', resourceType: 'SYNTHETIC', ipAddress: '203.0.113.9', userAgent: 'SECRETAGENT', ...data } });
  await audit({ actorId: userId, subjectId: userId, resourceId: `mine-${tag}`, metadata: { note: 'METADATAWORD' } });
  await audit({ actorId: otherUserId, subjectId: userId, resourceId: `read-by-other-${tag}` });
  await audit({ actorId: userId, subjectId: otherUserId, resourceId: 'THEIRRECORDID' });
  }

  return { documentId: document.id as string, documentBytes: bytes, storageKey: stored.storageKey, photoStorageKey: photo.storageKey, reportStorageKey: reportStored.storageKey, photoId: photoRow.id as string, keptId: kept.id as string, asideId: aside.id as string, ruleKey, policyId: policy.id as string };
}
