import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PROACTIVE_TYPES, PREGNANCY_TYPES, SECURITY_TYPES, TIMED_TYPES, isPregnancyTagged } from '../notification-kinds.js';

const SRC = join(import.meta.dirname, '..', '..', '..');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (['generated', '__tests__', 'node_modules'].includes(name)) return [];
    return statSync(path).isDirectory() ? walk(path) : name.endsWith('.ts') ? [path] : [];
  });
const files = walk(SRC);
const read = (path: string) => readFileSync(path, 'utf8');

describe('pregnancy notification kinds (M12.1 stage C, AC8a)', () => {
  it('has none yet, and a kind that claims pregnancy content is tagged, never a security notice', () => {
    expect([...PREGNANCY_TYPES]).toEqual([]);
    const known = [...PROACTIVE_TYPES, ...SECURITY_TYPES, ...TIMED_TYPES];
    for (const type of known) expect(/pregnan|gestation|antenatal|prenatal/i.test(type) === isPregnancyTagged(type), type).toBe(true);
    for (const type of PREGNANCY_TYPES) expect(SECURITY_TYPES, type).not.toContain(type);
  });

  it('is created only where the creation guard stands: no other code writes a notification or a delivery', () => {
    const writes = /\b(notification|notificationDelivery)\s*\.\s*(create|createMany|upsert)\b|INSERT\s+INTO\s+"Notification(Delivery)?"/;
    const writers = files.filter((path) => writes.test(read(path))).map((path) => path.slice(SRC.length));
    expect(writers).toEqual(['/modules/notifications/notifications.service.ts']);
    const service = read(join(SRC, 'modules', 'notifications', 'notifications.service.ts'));
    // each of the two creation paths asks the guard before it writes
    expect((service.match(/ongoingPregnancyLocked\(tx, userId\)/g) ?? []).length).toBe(2);
    expect((service.match(/tx\.notification\.create\(/g) ?? []).length).toBe(2);
  });

  it('never reads the life stage: not the creation guard, the dispatch guard nor the cancellation', () => {
    for (const path of ['notifications/pregnancy-guard.ts', 'notifications/notification-kinds.ts']) expect(read(join(SRC, 'modules', path)), path).not.toMatch(/lifeStage|LifeStage|life-stage/);
    const dispatch = read(join(SRC, 'modules', 'notifications', 'notification-dispatch.service.ts'));
    expect(dispatch).not.toMatch(/lifeStage|LifeStage|life-stage/);
    expect((dispatch.match(/this\.pregnancyOngoing\(userId\)/g) ?? []).length).toBe(3);
    expect((dispatch.match(/ongoingPregnancy\(this\.prisma, userId\)/g) ?? []).length).toBe(1);
  });

  it('closes what is waiting whenever a pregnancy record is created, changed or removed, and nowhere changes her stage', () => {
    const sections = read(join(SRC, 'modules', 'health-profile', 'sections', 'profile-sections.service.ts'));
    expect((sections.match(/cancelPregnancyDeliveriesIfNone\(tx, /g) ?? []).length).toBe(3);
    expect(sections).not.toMatch(/lifeStageEntry|LifeStageService/);
  });
});
