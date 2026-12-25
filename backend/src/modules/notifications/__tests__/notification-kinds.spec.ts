import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PROACTIVE_TYPES, SECURITY_TYPES, TIMED_TYPES } from '../notification-kinds.js';
import { NOTIFICATION_TEMPLATES } from '../notification-templates.js';

const ROOT = join(process.cwd(), 'src');
const sources = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' || entry.name === 'generated' ? [] : sources(path);
    return path.endsWith('.ts') ? [path] : [];
  });
const code = sources(ROOT).map((file) => ({ file: relative(ROOT, file), text: readFileSync(file, 'utf8') }));

/** The gate (M8.3 stage D; IDN-093, PRO-001, PRO-020): every message FEMME starts obeys her controls. */
describe('the proactive-prompt gate', () => {
  it('classifies every notification type: security, time-critical or proactive, and nothing twice', () => {
    const classified = [...SECURITY_TYPES, ...TIMED_TYPES, ...PROACTIVE_TYPES];
    expect(new Set(classified).size).toBe(classified.length);
    expect([...classified].sort()).toEqual(Object.keys(NOTIFICATION_TEMPLATES).sort());
  });

  it('makes notifications in one place only, and uses the time-critical path only for medicines', () => {
    const makers = code.filter(({ text }) => /\.notification\.(create|createMany|upsert)\b|\.notificationDelivery\.(create|createMany)\b/.test(text)).map(({ file }) => file);
    expect(makers).toEqual(['modules/notifications/notifications.service.ts']);
    const timed = code.filter(({ text }) => /\.deliverNow\(/.test(text)).map(({ file }) => file);
    expect(timed).toEqual(['modules/medication-reminders/reminder-sender.service.ts']);
  });

  it('sends each proactive type only through ordinary planning, in a category she can pause (reminders, or health insights for the observations of M14.4)', () => {
    for (const type of PROACTIVE_TYPES) {
      const users = code.filter(({ file, text }) => text.includes(`'${type}'`) && !file.startsWith('modules/notifications/'));
      expect(users.length, type).toBeGreaterThan(0);
      for (const { file, text } of users) {
        expect(text, file).toMatch(/this\.notifications\.plan\(/);
        expect(text, file).not.toMatch(/deliverNow|NotificationCategory\.SECURITY/);
        expect(text, file).toMatch(/NotificationCategory\.(REMINDERS|HEALTH_INSIGHTS)/);
      }
    }
  });

  it('is enforced by planning itself, not only by this test', () => {
    const service = readFileSync(join(ROOT, 'modules/notifications/notifications.service.ts'), 'utf8');
    expect(service).toMatch(/isProactive\(request\.type\) && category === NotificationCategory\.SECURITY/);
    expect(service).toMatch(/if \(isProactive\(request\.type\)\) throw/);
  });
});
