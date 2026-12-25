import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { GENERAL_SAFETY_RULES, POSTPARTUM_SAFETY_RULES, PREGNANCY_GUIDANCE } from '../../../cli/demo-data/demo-rule-parameters.js';
import { PROACTIVE_TYPES, SECURITY_TYPES, TIMED_TYPES } from '../../notifications/notification-kinds.js';
import { NOTIFICATION_TEMPLATES } from '../../notifications/notification-templates.js';
import { FEEDING_GUIDANCE_KEY } from '../../pregnancy-tools/urgent-guidance.js';
import { SAFETY_LEVELS } from '../safety-rule.js';

/**
 * M8.4 (PRO-011, D2 to D5): the safety path and the engagement path stay apart, and a test says so. Nothing here changes behaviour; each guard fails
 * the moment someone joins the two: a safety file that imports reminders or preferences, an engagement file that carries safety wording, a safety
 * result routed through a notification.
 */
const ROOT = join(process.cwd(), 'src');
const MODULES = join(ROOT, 'modules');
const files = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'generated' ? [] : files(path);
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
const read = (module: string) => files(join(MODULES, module)).map((file) => ({ file: relative(ROOT, file), text: readFileSync(file, 'utf8') }));

/** The parts of FEMME that start things on a schedule or follow what she chose to be told (D2, D4). */
const ENGAGEMENT = ['notifications', 'check-ins', 'medication-reminders', 'logging-reminders', 'proactive', 'personalisation', 'experience'] as const;
/** Everything the safety path must not lean on: engagement, and anything that predicts or infers from her behaviour (finding 5). */
const FORBIDDEN_FOR_SAFETY = [...ENGAGEMENT, 'onboarding', 'email', 'cycle-predictions', 'fertility', 'cross-condition', 'findings', 'pattern-discovery', 'health-analytics', 'reproductive-analysis'] as const;

const ENGAGEMENT_TABLES = [
  'Notification', 'NotificationDelivery', 'NotificationPreference', 'NotificationSettings', 'NotificationCategoryControl', 'MedicationReminderSetting', 'MedicationReminder',
  'MedicationReminderPreference', 'CheckInSchedule', 'CheckInOccurrence', 'CheckInPreference', 'LabFollowUpReminder', 'LoggingReminder', 'PreferenceEntry', 'PreferenceChange',
  'EngagementDay', 'PersonalisationControl', 'ProactiveObservation', 'ProactiveKindStat', 'ProactiveDecision', 'ProactiveRun', 'AdaptationOutcome', 'AdaptationFeedback',
] as const;
const camel = (name: string) => name[0]!.toLowerCase() + name.slice(1);

const importsOf = (text: string) => [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1]!);
const importedModule = (path: string): string | null => /modules\/([a-z-]+)\//.exec(path)?.[1] ?? /^(?:\.\.\/)+([a-z-]+)\//.exec(path)?.[1] ?? null;
const namesTable = (text: string, table: string) => new RegExp(`\\.${camel(table)}\\b|["'\`]${table}["'\`]|"${table}"`).test(text);

const safety = read('safety');

describe('the source guard: the safety path imports nothing from engagement, and reads none of its tables (PRO-011 D2)', () => {
  it('finds the safety files it is guarding', () => {
    expect(safety.map(({ file }) => file)).toEqual(expect.arrayContaining(['modules/safety/safety.service.ts', 'modules/safety/safety-evaluator.ts', 'modules/safety/safety.interceptor.ts']));
  });

  it('imports no engagement, onboarding, email, prediction or analysis module', () => {
    for (const { file, text } of safety) {
      for (const path of importsOf(text)) {
        const module = importedModule(path);
        expect(FORBIDDEN_FOR_SAFETY as readonly string[], `${file} imports ${path}`).not.toContain(module);
      }
    }
  });

  it('names no table of reminders, notifications, check-in schedules, preferences, personalisation or the proactive engine', () => {
    for (const { file, text } of safety) for (const table of ENGAGEMENT_TABLES) expect(namesTable(text, table), `${file} names ${table}`).toBe(false);
  });

  it('is not tricked by a path or table written another way (the detectors work)', () => {
    expect(importedModule("../notifications/notifications.service.js")).toBe('notifications');
    expect(importedModule("../../modules/proactive/engine.js")).toBe('proactive');
    expect(importsOf("import { A } from '../check-ins/x.js';\nexport { B } from \"../personalisation/y.js\";")).toEqual(['../check-ins/x.js', '../personalisation/y.js']);
    expect(namesTable('await tx.notificationDelivery.create({})', 'NotificationDelivery')).toBe(true);
    expect(namesTable('SELECT * FROM "CheckInSchedule"', 'CheckInSchedule')).toBe(true);
    expect(namesTable('const x = wellbeingCheckIn', 'CheckInSchedule')).toBe(false);
  });

  it('every engagement table it knows still exists (so the list cannot rot into an empty guard)', () => {
    const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
    for (const table of ENGAGEMENT_TABLES) expect(schema, table).toMatch(new RegExp(`^model ${table} \\{`, 'm'));
  });
});

describe('the other direction: no engagement module reaches the safety path or its tables (D5)', () => {
  it('imports nothing from the safety module', () => {
    for (const module of ENGAGEMENT) {
      for (const { file, text } of read(module)) for (const path of importsOf(text)) expect(importedModule(path), `${file} imports ${path}`).not.toBe('safety');
    }
  });

  it('never writes a safety notice, and only the proactive store reads them, to hold back after a warning, taking dates, the level and the record it was about, never the guidance', () => {
    const readers: string[] = [];
    for (const module of ENGAGEMENT) {
      for (const { file, text } of read(module)) {
        if (!namesTable(text, 'SafetyNotice')) continue;
        readers.push(file);
        expect(text, file).not.toMatch(/\.safetyNotice\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/);
        for (const call of text.matchAll(/\.safetyNotice\.(\w+)\(\{([\s\S]*?)\}\)/g)) {
          expect(['findFirst', 'findMany', 'count'], `${file} ${call[1]}`).toContain(call[1]);
          expect(call[2], file).not.toMatch(/guidance|rule|matches|body|text/i);
        }
      }
    }
    expect(readers).toEqual(['modules/proactive/proactive-store.ts']);
  });

  it('is the only place that makes notifications: the safety path writes none and counts toward no limit', () => {
    for (const { file, text } of safety) {
      expect(text, file).not.toMatch(/\.notification\.|\.notificationDelivery\.|NotificationsService|notifications\.plan\(|deliverNow\(/);
    }
  });
});

describe('the content guard: engagement content carries no safety rule, level or guidance (PRO-011 D4)', () => {
  const draft = JSON.parse(readFileSync(join(process.cwd(), '../docs/clinical-governance/M3.4-draft-rules.json'), 'utf8')) as { rules: Array<{ key: string }>; wording: Record<string, unknown> };
  const ruleKeys = [...draft.rules.map((rule) => rule.key), ...POSTPARTUM_SAFETY_RULES.map((rule) => rule.key), ...GENERAL_SAFETY_RULES.map((rule) => rule.key)];
  const guidanceKeys = [...Object.keys(draft.wording), ...Object.keys(PREGNANCY_GUIDANCE), FEEDING_GUIDANCE_KEY];
  const levelWords = /\b(EMERGENCY_NOW|SAME_DAY|CONTACT_CLINICIAN)\b|emergency now|contact a clinician|same-day care/i;
  const carriesKey = (text: string) => ruleKeys.some((key) => text.includes(key)) || guidanceKeys.some((key) => text.includes(key));
  /** What she would read: any rule key, guidance key or level word. */
  const carries = (text: string) => carriesKey(text) || levelWords.test(text);

  it('knows what it is looking for', () => {
    expect(ruleKeys.length).toBeGreaterThanOrEqual(14);
    expect(new Set(ruleKeys).size).toBe(ruleKeys.length);
    expect(guidanceKeys.length).toBeGreaterThanOrEqual(10);
    expect([...SAFETY_LEVELS]).toEqual(['EMERGENCY_NOW', 'SAME_DAY', 'CONTACT_CLINICIAN']);
  });

  it('notices a rule key, a guidance key and a level word when one is there (the detector works)', () => {
    expect(carries(`Your result matched ${ruleKeys[0]}`)).toBe(true);
    expect(carries(`See ${guidanceKeys[0]}`)).toBe(true);
    expect(carries('Level: EMERGENCY_NOW')).toBe(true);
    expect(carries('Please contact a clinician today')).toBe(true);
    expect(carries('Your 30-day summary is ready')).toBe(false);
  });

  it('no notification template, in any version, carries one', () => {
    for (const [type, versions] of Object.entries(NOTIFICATION_TEMPLATES)) {
      for (const [version, template] of Object.entries(versions)) expect(carries(`${template.title} ${template.lines.join(' ')}`), `${type} v${version}`).toBe(false);
    }
  });

  it('no source file of the engagement modules names a rule key, a guidance key or a level label, whatever string it is in', () => {
    for (const module of ENGAGEMENT) {
      for (const { file, text } of read(module)) {
        expect(carriesKey(text), file).toBe(false);
        // the level constant itself may be named once, by the proactive store, to hold back after an emergency warning; never as words she reads
        expect(text.replace(/level: 'EMERGENCY_NOW'/g, ''), file).not.toMatch(levelWords);
      }
    }
  });

  it('no wording the proactive engine can show her carries one, in any of its four languages', async () => {
    const { WORDING, POINTER } = await import('../../proactive/copy/templates.js');
    const { REASONS } = await import('../../proactive/copy/reasons.js');
    const texts = [...Object.values(WORDING).flatMap((languages) => Object.values(languages).flatMap((wording) => Object.values(wording))), ...Object.values(POINTER).flatMap((p) => Object.values(p)), ...Object.values(REASONS)];
    expect(texts.length).toBeGreaterThan(100);
    for (const text of texts) expect(carries(String(text)), String(text)).toBe(false);
  });

  it('a safety rule key or guidance key is never a notification type, so it can never be a proactive, security or time-critical one', () => {
    const types = [...PROACTIVE_TYPES, ...SECURITY_TYPES, ...TIMED_TYPES];
    for (const key of [...ruleKeys, ...guidanceKeys]) expect(types, key).not.toContain(key);
    for (const type of types) expect(carries(type), type).toBe(false);
  });
});
