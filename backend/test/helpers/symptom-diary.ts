import type { PrismaService } from '../../src/database/prisma/prisma.service.js';
import { WORKFLOW_PROVENANCE } from '../../src/modules/health-records/provenance.js';

/**
 * Writes symptom entries for a test account straight to the database, as the API would store them. A diary of hundreds of
 * entries posted one request at a time opens hundreds of connections, and the whole suite already comes close to the
 * machine's limit on them, so the tests of the pattern search use this for the bulk of their records.
 */
const CODES: Record<string, string> = { Fatigue: 'FATIGUE', 'Night sweats': 'NIGHT_SWEATS', Headache: 'HEADACHE' };

const row = (userId: string, name: string, day: string) => ({
  userId, name, termVocabulary: 'symptom', termCode: CODES[name], termDisplay: name, termVersion: 1, termMapping: 'MAPPED' as const,
  startedOn: new Date(`${day}T00:00:00Z`), startedPrecision: 'DAY' as const, ...WORKFLOW_PROVENANCE.patientStructuredEntry,
});

export async function addSymptoms(prisma: PrismaService, userId: string, entries: ReadonlyArray<{ name: string; day: string }>): Promise<void> {
  if (entries.some((entry) => !CODES[entry.name])) throw new Error('A symptom this helper does not know');
  await prisma.symptomEntry.createMany({ data: entries.map((entry) => row(userId, entry.name, entry.day)) });
}

export async function addSymptom(prisma: PrismaService, userId: string, name: string, day: string): Promise<{ id: string }> {
  if (!CODES[name]) throw new Error('A symptom this helper does not know');
  return prisma.symptomEntry.create({ data: row(userId, name, day), select: { id: true } });
}
