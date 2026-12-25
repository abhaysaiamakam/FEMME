import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { AppointmentsService } from '../src/modules/pregnancy-tools/appointments.service.js';
import { createVerifiedAccount, login } from './helpers/auth-flow.js';
import { createTestApp } from './helpers/create-test-app.js';
import { dayIn } from './helpers/her-day.js';

/**
 * H4 stage A (M9.6): her notes about a visit, and the preparation brief for the visit ahead. Synthetic data only.
 */
describe('Appointment notes and visit preparation (e2e, H4 stage A)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const users: string[] = [];
  const http = () => request(app.getHttpServer());
  const ago = (days: number) => dayIn(new Date(Date.now() - days * 86_400_000), 'UTC');
  type Her = { id: string; auth: { Authorization: string } };
  const account = async (): Promise<Her> => {
    const created = await createVerifiedAccount(app, prisma);
    users.push(created.userId);
    await prisma.userPreferences.create({ data: { userId: created.userId, timeZone: 'UTC', language: 'en' } });
    return { id: created.userId, auth: { Authorization: `Bearer ${(await login(app, created)).accessToken}` } };
  };
  const visit = async (her: Her, day: string, over: object = {}) =>
    (await http().post('/health/appointments').set(her.auth).send({ kind: 'OTHER', title: 'Check-up', day, ...over }).expect(201)).body as { id: string; revision: number };
  const attended = async (her: Her, day: string, title = 'Earlier visit') => {
    const made = await visit(her, day, { title });
    await http().patch(`/health/appointments/${made.id}`).set(her.auth).send({ status: 'ATTENDED', expectedRevision: made.revision }).expect(200);
    return made.id;
  };
  const note = (her: Her, appointmentId: string, body: object) => http().post(`/health/appointments/${appointmentId}/notes`).set(her.auth).send(body);
  const symptom = (her: Her, name: string, day: string) => http().post('/health/symptoms').set(her.auth).send({ name, severity: 'MILD', startedOn: { value: day, precision: 'DAY' } }).expect(201);
  const weight = (her: Her, value: number, day: string) => http().post('/health/measurements').set(her.auth).send({ type: 'WEIGHT', value, unit: 'kg', measuredOn: { value: day, precision: 'DAY' } }).expect(201);

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  }, 180_000);
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await app.close();
  });

  it('keeps her questions, what was said, follow-ups and medicine changes as her own words, corrects them with a revision and deletes them', async () => {
    const her = await account();
    const id = await attended(her, ago(2));
    const question = (await note(her, id, { kind: 'QUESTION', text: '  Can I ask about my sleep?  ' }).expect(201)).body;
    expect(question).toMatchObject({ kind: 'QUESTION', text: 'Can I ask about my sleep?', done: false, revision: 1, source: 'USER_ENTERED', verification: 'UNVERIFIED' });
    for (const kind of ['VISIT_SUMMARY', 'FOLLOW_UP', 'MEDICINE_CHANGE']) await note(her, id, { kind, text: `${kind} line` }).expect(201);
    expect((await http().get(`/health/appointments/${id}/notes`).query({ kind: 'FOLLOW_UP' }).set(her.auth).expect(200)).body.data).toHaveLength(1);
    expect((await http().get(`/health/appointments/${id}/notes`).set(her.auth).expect(200)).body.data).toHaveLength(4);
    for (const bad of [{ kind: 'QUESTION', text: '   ' }, { kind: 'QUESTION', text: 'x'.repeat(501) }, { kind: 'ADVICE', text: 'x' }, { text: 'no kind' }, { kind: 'QUESTION', text: 'x', source: 'IMPORTED' }]) {
      await note(her, id, bad).expect(400);
    }
    const path = `/health/appointments/${id}/notes/${question.id}`;
    await http().patch(path).set(her.auth).send({ done: true }).expect(400); // needs expectedRevision
    await http().patch(path).set(her.auth).send({ expectedRevision: 1 }).expect(400); // needs a field
    const ticked = (await http().patch(path).set(her.auth).send({ done: true, expectedRevision: 1 }).expect(200)).body;
    expect(ticked).toMatchObject({ done: true, revision: 2 });
    await http().patch(path).set(her.auth).send({ done: false, expectedRevision: 1 }).expect(409); // stale
    await http().delete(path).set(her.auth).expect(200);
    await http().delete(path).set(her.auth).expect(404);
    expect((await http().get(`/health/appointments/${id}/notes`).set(her.auth).expect(200)).body.data).toHaveLength(3);
    // deleting the visit takes its notes with it
    await http().delete(`/health/appointments/${id}`).set(her.auth).expect(200);
    expect(await prisma.appointmentNote.count({ where: { appointmentId: id } })).toBe(0);
  });

  it('never changes any other record: a medicine change she notes leaves her medicines as they are', async () => {
    const her = await account();
    await http().post('/health/medications').set(her.auth).send({ name: 'Synthetic tablet', status: 'ACTIVE' }).expect(201);
    const id = await attended(her, ago(1));
    await note(her, id, { kind: 'MEDICINE_CHANGE', text: 'Told to stop the synthetic tablet' }).expect(201);
    const medicines = await prisma.medication.findMany({ where: { userId: her.id } });
    expect(medicines.map((m) => [m.name, m.status])).toEqual([['Synthetic tablet', 'ACTIVE']]);
    expect(await prisma.medicationDoseLog.count({ where: { userId: her.id } })).toBe(0);
  });

  it('is only hers: another account sees, changes and prepares nothing, and an unknown visit is not found', async () => {
    const her = await account();
    const other = await account();
    const id = await attended(her, ago(1));
    const made = (await note(her, id, { kind: 'QUESTION', text: 'Private question' }).expect(201)).body;
    await http().get(`/health/appointments/${id}/notes`).set(other.auth).expect(404);
    await note(other, id, { kind: 'QUESTION', text: 'x' }).expect(404);
    await http().patch(`/health/appointments/${id}/notes/${made.id}`).set(other.auth).send({ done: true, expectedRevision: 1 }).expect(404);
    await http().delete(`/health/appointments/${id}/notes/${made.id}`).set(other.auth).expect(404);
    await http().get(`/health/appointments/${id}/preparation`).set(other.auth).expect(404);
    await http().get('/health/appointments/not-a-visit/preparation').set(her.auth).expect(404);
    await http().get(`/health/appointments/${id}/notes`).expect(401);
    await http().get(`/health/appointments/${id}/preparation`).expect(401);
    // a note asked for through another visit of hers is not found
    const elsewhere = await attended(her, ago(5), 'Another visit');
    await http().patch(`/health/appointments/${elsewhere}/notes/${made.id}`).set(her.auth).send({ done: true, expectedRevision: 1 }).expect(404);
  });

  it('gathers her records since her last attended visit with her questions and open follow-ups, and judges nothing', async () => {
    const her = await account();
    const earlier = await attended(her, ago(40), 'Earlier visit');
    const last = await attended(her, ago(20), 'Last visit');
    await note(her, earlier, { kind: 'FOLLOW_UP', text: 'Old follow-up from before the last visit' }).expect(201);
    const open = (await note(her, last, { kind: 'FOLLOW_UP', text: 'Book a blood test' }).expect(201)).body;
    const closed = (await note(her, last, { kind: 'FOLLOW_UP', text: 'Already done follow-up' }).expect(201)).body;
    await http().patch(`/health/appointments/${last}/notes/${closed.id}`).set(her.auth).send({ done: true, expectedRevision: 1 }).expect(200);
    await symptom(her, 'Before the last visit', ago(30));
    await symptom(her, 'Headache', ago(10));
    await symptom(her, 'Headache', ago(3));
    await symptom(her, 'Tiredness', ago(5));
    await weight(her, 61.5, ago(30));
    await weight(her, 62.5, ago(4));
    await http().post('/health/medications').set(her.auth).send({ name: 'Synthetic tablet', status: 'ACTIVE' }).expect(201);
    await http().post('/health/journal').set(her.auth).send({ content: 'SECRETJOURNALWORD', occurredAt: new Date().toISOString() }).expect(201);
    const next = await visit(her, ago(-7), { title: 'Next visit' });
    await note(her, next.id, { kind: 'QUESTION', text: 'What is the plan?' }).expect(201);
    const brief = (await http().get(`/health/appointments/${next.id}/preparation`).set(her.auth).expect(200)).body;

    expect(brief.appointment).toMatchObject({ id: next.id, title: 'Next visit', status: 'PLANNED' });
    expect(brief.period).toMatchObject({ from: ago(20), to: ago(0), basis: 'SINCE_LAST_ATTENDED_VISIT' });
    expect(brief.questions.map((q: { text: string }) => q.text)).toEqual(['What is the plan?']);
    expect(brief.openFollowUps.map((f: { text: string }) => f.text)).toEqual(['Book a blood test', 'Old follow-up from before the last visit']);
    expect(brief.openFollowUps[0]).toMatchObject({ id: open.id, from: { appointmentId: last, title: 'Last visit' } });
    expect(brief.symptoms).toEqual([{ name: 'Headache', count: 2, latestDay: ago(3) }, { name: 'Tiredness', count: 1, latestDay: ago(5) }]);
    expect(brief.weight).toEqual([{ day: ago(4), value: 62.5, unit: 'kg' }]);
    expect(brief.medicines.map((m: { name: string }) => m.name)).toEqual(['Synthetic tablet']);
    expect(brief.note).toMatch(/nothing here says that a value is normal/i);
    expect(brief.note).toMatch(/do not wait for the visit if you are worried now/i);
    expect(JSON.stringify(brief)).not.toMatch(/SECRETJOURNALWORD|\b(improved|worsened|abnormal|healthy)\b/i);
  });

  it('counts only a visit she attended as her last visit, and leaves out a symptom set aside as a duplicate', async () => {
    const her = await account();
    await attended(her, ago(50), 'Attended long ago');
    const planned = await visit(her, ago(15), { title: 'Planned and never attended' });
    const cancelled = await visit(her, ago(10), { title: 'Cancelled' });
    await http().patch(`/health/appointments/${cancelled.id}`).set(her.auth).send({ status: 'CANCELLED', expectedRevision: cancelled.revision }).expect(200);
    expect(planned.id).toBeTruthy();
    await symptom(her, 'Between the two', ago(30));
    const kept = (await symptom(her, 'Counted twice', ago(2))).body as { id: string };
    const copy = (await symptom(her, 'Counted twice', ago(2))).body as { id: string };
    await http().post('/health/duplicates/decisions').set(her.auth).send({ type: 'SYMPTOM', recordIds: [kept.id, copy.id], keptId: kept.id, choice: 'SAME_THING' }).expect(201);
    const next = await visit(her, ago(-2));
    const brief = (await http().get(`/health/appointments/${next.id}/preparation`).set(her.auth).expect(200)).body;
    expect(brief.period).toMatchObject({ from: ago(50), basis: 'SINCE_LAST_ATTENDED_VISIT' });
    expect(brief.symptoms).toEqual([{ name: 'Counted twice', count: 1, latestDay: ago(2) }, { name: 'Between the two', count: 1, latestDay: ago(30) }].sort((x, y) => y.count - x.count || x.name.localeCompare(y.name)));
  });

  it('lists for the proactive engine only planned visits inside the days asked, and the revision of each (H4)', async () => {
    const her = await account();
    const service = app.get(AppointmentsService);
    const soon = await visit(her, ago(-2));
    const cancelled = await visit(her, ago(-3));
    await http().patch(`/health/appointments/${cancelled.id}`).set(her.auth).send({ status: 'CANCELLED', expectedRevision: cancelled.revision }).expect(200);
    await visit(her, ago(-20));
    const from = new Date(`${ago(0)}T00:00:00.000Z`);
    const listed = await service.upcoming(her.id, from, new Date(from.getTime() + 7 * 86_400_000));
    expect(listed.map((row) => row.id)).toEqual([soon.id]);
    const other = await account();
    expect([...(await service.revisions(other.id, [soon.id, cancelled.id])).keys()]).toEqual([]);
    expect(await service.revisions(her.id, [soon.id, cancelled.id, 'nothing'])).toEqual(new Map([[soon.id, 1], [cancelled.id, 2]]));
  });

  it('uses the 90 days before the visit when she has attended none, and shows nothing of anyone else', async () => {
    const her = await account();
    const other = await account();
    await symptom(her, 'Within ninety days', ago(30));
    await symptom(her, 'Older than ninety days', ago(100));
    await symptom(other, 'Someone else', ago(2));
    const next = await visit(her, ago(-3));
    const brief = (await http().get(`/health/appointments/${next.id}/preparation`).set(her.auth).expect(200)).body;
    expect(brief.period.basis).toBe('LAST_90_DAYS');
    expect(brief.symptoms.map((s: { name: string }) => s.name)).toEqual(['Within ninety days']);
    expect(brief.questions).toEqual([]);
    expect(brief.openFollowUps).toEqual([]);
  });
});
