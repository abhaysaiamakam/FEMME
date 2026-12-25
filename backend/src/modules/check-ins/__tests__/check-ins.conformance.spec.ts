import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = join(process.cwd(), 'src');
const FOLDER = join(ROOT, 'modules/check-ins');
const sources = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'generated' ? [] : sources(path);
    return path.endsWith('.ts') ? [path] : [];
  });

const WRITES = /\.checkInSchedule\.(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany)\b/;
const SQL_WRITES = /(UPDATE|INSERT\s+INTO|DELETE\s+FROM)\s+"CheckInSchedule"/i;
const NESTED = /\b(schedule|schedules|checkIns)\s*:\s*\{\s*(create|connectOrCreate|update|upsert|delete|updateMany|deleteMany)\b/;

/** D5 (PRO-030): only her own request, through one service, creates, changes or deletes a check-in schedule. */
describe('check-in schedules are written only by her request (M8.3, D5)', () => {
  const all = sources(ROOT);

  it('is written by the check-ins service and by nothing else in the application', () => {
    const writers = all.filter((file) => WRITES.test(readFileSync(file, 'utf8')) || SQL_WRITES.test(readFileSync(file, 'utf8')) || NESTED.test(readFileSync(file, 'utf8')));
    expect(writers.map((file) => relative(ROOT, file))).toEqual(['modules/check-ins/check-in-schedules.service.ts']);
  });

  it('is reached only from the owner’s controller, which is behind sign-in', () => {
    const controller = readFileSync(join(FOLDER, 'check-in-schedules.controller.ts'), 'utf8');
    expect(controller).toMatch(/@UseGuards\(JwtAuthGuard\)/);
    // every method passes the signed-in user, never an id from the request
    const calls = [...controller.matchAll(/this\.schedules\.(\w+)\(([^)]*)\)/g)];
    expect(calls.length).toBe(8);
    for (const call of calls) expect(call[2]).toMatch(/^req\.user\.userId/);
    // the service is provided by its own module and used by no other module
    const users = all.filter((file) => /CheckInSchedulesService/.test(readFileSync(file, 'utf8'))).map((file) => relative(ROOT, file)).sort();
    // the responses service uses it for one thing only: stopping the check-in an occurrence came from (checked below)
    // M13.6: FEMME AI's drafts service is the one outside caller, for a tracking reminder or a pause of all check-ins she asked for and confirmed with the token the app issued (owner-approved plan D1)
    // M14.4: the proactive service only lists her check-ins due today, for the Today feed (a read, as the owner)
    expect(users).toEqual(['modules/ai-logging/ai-drafts.service.ts', 'modules/check-ins/check-in-responses.service.ts', 'modules/check-ins/check-in-schedules.controller.ts', 'modules/check-ins/check-in-schedules.module.ts', 'modules/check-ins/check-in-schedules.service.ts', 'modules/proactive/proactive.service.ts']);
  });

  it('is never written by the planner, which writes occurrences only', () => {
    const planner = readFileSync(join(FOLDER, 'check-in-planner.service.ts'), 'utf8') + readFileSync(join(FOLDER, 'check-in-planner.processor.ts'), 'utf8');
    expect(planner).not.toMatch(WRITES);
    expect(planner).not.toMatch(SQL_WRITES);
  });

  it('is never written by the sender either, which goes through ordinary notification planning only (D6)', () => {
    const sender = readFileSync(join(FOLDER, 'check-in-sender.service.ts'), 'utf8');
    expect(sender).not.toMatch(WRITES);
    expect(sender).not.toMatch(SQL_WRITES);
    // the time-critical path of medicines is not for check-ins: they obey quiet hours, her limit, pause and snooze
    expect(sender).not.toMatch(/deliverNow|\.notification\.(create|createMany|update|updateMany|delete)|\.notificationDelivery\./);
    expect(sender).toMatch(/this\.notifications\.plan\(/);
    expect(sender).toMatch(/maxDelayMs/);
  });

  it('reads no health record to decide or to word a check-in', () => {
    const delegates = (file: string) => [...new Set([...readFileSync(join(FOLDER, file), 'utf8').matchAll(/\b(?:this\.prisma|tx)\.([a-z]\w*)\./g)].map((match) => match[1]))].sort();
    expect(delegates('check-in-sender.service.ts')).toEqual(['checkInOccurrence']);
    // the planner also reads her account state through the schedule, and nothing else
    expect(delegates('check-in-planner.service.ts')).toEqual(['checkInOccurrence', 'checkInSchedule']);
  });

  it('her responses write occurrences and one wellbeing record through its own service, and stop only through the schedules service', () => {
    const responses = readFileSync(join(FOLDER, 'check-in-responses.service.ts'), 'utf8');
    expect(responses).not.toMatch(WRITES);
    expect(responses).not.toMatch(SQL_WRITES);
    // the wellbeing record is made by its one writer, never by this service
    expect(responses).not.toMatch(/\.wellbeingCheckIn\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/);
    expect(responses).toMatch(/this\.wellbeing\.create\(/);
    expect([...responses.matchAll(/this\.wellbeing\.(\w+)\(/g)].map((match) => match[1])).toEqual(['create']);
    // the only thing it asks of the schedules service
    expect([...new Set([...responses.matchAll(/this\.schedules\.(\w+)\(/g)].map((match) => match[1]))]).toEqual(['stopFromOccurrence']);
    // no notification is made or changed from here
    expect(responses).not.toMatch(/\.notification\./);
  });

  it('the occurrences controller is behind sign-in and passes only the signed-in user', () => {
    const controller = readFileSync(join(FOLDER, 'check-in-occurrences.controller.ts'), 'utf8');
    expect(controller).toMatch(/@UseGuards\(JwtAuthGuard\)/);
    const calls = [...controller.matchAll(/this\.responses\.(\w+)\(([^)]*)\)/g)];
    expect(calls.map((call) => call[1])).toEqual(['history', 'get', 'answer', 'skip', 'later', 'stop']);
    for (const call of calls) expect(call[2]).toMatch(/^req\.user\.userId/);
  });

  it('the follow-ups and the inactivity message write no schedule, and read no value or text of a record', () => {
    const followUps = readFileSync(join(FOLDER, 'check-in-follow-ups.service.ts'), 'utf8');
    const inactivity = readFileSync(join(FOLDER, 'check-in-inactivity.service.ts'), 'utf8');
    for (const text of [followUps, inactivity]) {
      expect(text).not.toMatch(WRITES);
      expect(text).not.toMatch(SQL_WRITES);
    }
    // the follow-up asks whether a review is finished and a value confirmed, never what the value is
    expect(followUps).not.toMatch(/originalValue|reviewedValue|originalTestName|reviewedTestName|originalEvidence|laboratoryResult\b/);
    // the inactivity message reads only times, and none of the records earlier decisions keep from other readers
    expect(inactivity).not.toMatch(/"(JournalEntry|BleedingDay|SleepEntry|ActivityEntry|FoodEntry|HydrationEntry|WellbeingCheckIn)"/);
    expect([...inactivity.matchAll(/SELECT max\("(\w+)"\)/g)].map((match) => match[1]).every((column) => ['createdAt', 'recordedAt', 'answeredAt', 'updatedAt'].includes(column))).toBe(true);
    // and it keeps nothing about her use but the date of the last message
    expect([...inactivity.matchAll(/checkInPreference\.upsert\(\{[^;]*\}\)/g)].join('')).not.toMatch(/count|score|streak/i);
  });

  it('would find a write if there were one', () => {
    expect('tx.checkInSchedule.create({})').toMatch(WRITES);
    expect('this.prisma.checkInSchedule.updateMany({})').toMatch(WRITES);
    expect('UPDATE "CheckInSchedule" SET x').toMatch(SQL_WRITES);
    expect('data: { checkIns: { create: {} } }').toMatch(NESTED);
  });

  it('is also true of the database rules the migration adds: they write occurrences, never a schedule', () => {
    const sql = readFileSync(join(process.cwd(), 'prisma/migrations/20261209070000_check_ins/migration.sql'), 'utf8');
    expect(sql).not.toMatch(SQL_WRITES);
    expect(sql).toMatch(/UPDATE "CheckInOccurrence"/);
  });
});
