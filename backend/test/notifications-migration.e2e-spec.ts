import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { expectDbError } from './helpers/db-error.js';
import { createScratchDatabase, migrateDeploy, rollbackThrough, type ScratchDatabase } from './helpers/scratch-database.js';

const MIGRATION = '20261208220000_notifications';
const TABLES = ['Notification', 'NotificationCategoryControl', 'NotificationDelivery', 'NotificationSettings'];

describe('notifications migration and rules (e2e, M8.1)', () => {
  let db: ScratchDatabase;
  const present = async () => (await db.query<{ t: string }>(`SELECT table_name AS t FROM information_schema.tables WHERE table_name = ANY($1) ORDER BY 1`, [TABLES])).map((row) => row.t);
  const notice = (id: string, user = 'u', over: Record<string, string> = {}) => {
    const row = { id: `'${id}'`, userId: `'${user}'`, category: `'REMINDERS'`, type: `'synthetic.x'`, subjectRef: `'s'`, dedupeKey: `'${id}'`, templateVersion: '1', dueAt: 'now()', ...over };
    return db.exec(`INSERT INTO "Notification" (${Object.keys(row).map((k) => `"${k}"`).join(',')}) VALUES (${Object.values(row).join(',')});`);
  };

  beforeAll(async () => {
    db = await createScratchDatabase('femme_m81_migration');
    expect(migrateDeploy(db.url).ok).toBe(true);
    await rollbackThrough(db, MIGRATION);
    expect(await present()).toEqual([]);
    const again = migrateDeploy(db.url);
    expect(again.ok, again.output).toBe(true);
    expect(await present()).toEqual(TABLES);
    for (const user of ['u', 'v']) await db.exec(`INSERT INTO "User" ("id","email","passwordHash","updatedAt") VALUES ('${user}','${user}@m81.test','x',now());`);
  }, 240_000);

  afterAll(async () => {
    await db?.drop();
  });

  it('holds codes and ids only, once per person and key', async () => {
    await notice('n1');
    await expectDbError(notice('n2', 'u', { type: `'Free Text'` }), /Notification_type_is_a_code/);
    await expectDbError(notice('n3', 'u', { subjectRef: `'her headache'` }), /Notification_subject_is_an_id/);
    await expectDbError(notice('n4', 'u', { templateVersion: '0' }), /Notification_template_version/);
    await expectDbError(notice('n5', 'u', { dedupeKey: `'n1'` }), /Notification_userId_dedupeKey_key/);
    await notice('n6', 'v', { dedupeKey: `'n1'` });
  });

  it('keeps a delivery with its owner, one per channel, with a time only once sent', async () => {
    const delivery = (id: string, extra = '', values = '', user = 'u') =>
      db.exec(`INSERT INTO "NotificationDelivery" ("id","notificationId","userId","channel"${extra}) VALUES ('${id}','n1','${user}','EMAIL'${values});`);
    await expectDbError(delivery('d0', '', '', 'v'), /NotificationDelivery_notificationId_userId_fkey/);
    await expectDbError(delivery('d1', ',"status"', `,'SENT'`), /NotificationDelivery_sent_has_time/);
    await expectDbError(delivery('d2', ',"sentAt"', ',now()'), /NotificationDelivery_sent_has_time/);
    await delivery('d3', ',"status","sentAt"', `,'SENT',now()`);
    await expectDbError(delivery('d4'), /NotificationDelivery_notificationId_channel_key/);
    await db.exec(`DELETE FROM "Notification" WHERE "id"='n1';`);
    expect(await db.query(`SELECT 1 FROM "NotificationDelivery" WHERE "id"='d3'`)).toEqual([]);
  });

  it('keeps only a hash of a sign-in signature', async () => {
    const device = (hash: string) => db.exec(`INSERT INTO "KnownDevice" ("id","userId","signatureHash") VALUES ('k-${hash.length}','u','${hash}');`);
    await expectDbError(device('Mozilla/5.0 (synthetic)'), /KnownDevice_hash_format/);
    await device('a'.repeat(64));
  });

  it('checks settings, and never lets security be controlled', async () => {
    const settings = (id: string, columns: string, values: string) => db.exec(`INSERT INTO "NotificationSettings" ("id","userId",${columns},"updatedAt") VALUES ('${id}','u',${values},now());`);
    await expectDbError(settings('s1', '"quietStart"', `'25:00'`), /NotificationSettings_times/);
    await expectDbError(settings('s2', '"quietStart","quietEnd"', `'08:00','08:00'`), /NotificationSettings_times/);
    await expectDbError(settings('s3', '"dailyLimit"', '0'), /NotificationSettings_limit/);
    await expectDbError(settings('s4', '"dailyLimit"', '51'), /NotificationSettings_limit/);
    await expectDbError(db.exec(`INSERT INTO "NotificationCategoryControl" ("id","userId","category","updatedAt") VALUES ('c1','u','SECURITY',now());`), /NotificationCategoryControl_not_security/);
  });

  it('rolls back only when nothing of hers is stored, and each kind alone refuses', async () => {
    const empty = () => db.exec(`DELETE FROM "Notification"; DELETE FROM "NotificationSettings"; DELETE FROM "NotificationCategoryControl";`);
    for (const make of [
      () => notice('r1'),
      () => db.exec(`INSERT INTO "NotificationSettings" ("id","userId","updatedAt") VALUES ('r2','u',now());`),
      () => db.exec(`INSERT INTO "NotificationCategoryControl" ("id","userId","category","updatedAt") VALUES ('r3','u','REMINDERS',now());`),
    ]) {
      await empty();
      await make();
      await expectDbError(rollbackThrough(db, MIGRATION), /Rollback refused: notification rows exist/);
    }
    await empty();
    await rollbackThrough(db, MIGRATION);
    expect(await present()).toEqual([]);
    expect(migrateDeploy(db.url).ok).toBe(true);
  }, 180_000);
});
