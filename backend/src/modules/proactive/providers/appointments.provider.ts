import { Injectable } from '@nestjs/common';

import { HealthEventsService } from '../../health-events/health-events.service.js';
import { AppointmentsService } from '../../pregnancy-tools/appointments.service.js';
import type { Candidate, SupportRef } from '../candidate.js';
import type { RefState } from '../policy/support.js';
import type { ProactiveProvider, ProviderContext } from '../provider.js';
import { isoDate, statesFromList, tryBuild, viewDay } from './util.js';

interface EventRow { id: string; type?: string; revision?: number; occurredOn?: unknown }
const AHEAD_DAYS = 7;

/**
 * An appointment she recorded that is coming up (M14.4 D17; PRO-040): offers help to prepare, using only that it exists and its date.
 * Never the clinician, the facility or the reason. It reads the appointment record (H3, M9.6) and, as before, appointments she recorded as health
 * events. A visit that is attended, cancelled or moved changes its revision, so an item made for it stops standing (PRO-043).
 */
@Injectable()
export class AppointmentsProvider implements ProactiveProvider {
  readonly id = 'appointments';
  readonly domain = 'APPOINTMENTS' as const;
  readonly kinds = ['APPOINTMENT_PREP'] as const;

  constructor(
    private readonly events: HealthEventsService,
    private readonly visits: AppointmentsService,
  ) {}

  private async appointments(userId: string): Promise<EventRow[]> {
    return ((await this.events.listMyEvents(userId)) as unknown as EventRow[]).filter((row) => row.type === 'APPOINTMENT');
  }

  async detect(ctx: ProviderContext): Promise<Candidate[]> {
    const out: Candidate[] = [];
    const today = new Date(`${isoDate(ctx.now)}T00:00:00.000Z`).getTime();
    for (const visit of await this.visits.upcoming(ctx.userId, new Date(today), new Date(today + AHEAD_DAYS * 86_400_000))) {
      const candidate = tryBuild({
        kind: 'APPOINTMENT_PREP', subjectKey: `appointment:${visit.id}`, supportClass: 'CONFIRMED_RECORD', support: [{ type: 'APPOINTMENT', id: visit.id, revision: visit.revision }],
        validFrom: ctx.now, validUntil: new Date(visit.day.getTime() + 86_400_000), whyCode: 'APPOINTMENT_ADDED', params: { date: isoDate(visit.day) },
        signals: { strength: 90, novelty: 80, actionability: 95, ageDays: 0 }, inputKey: `${visit.id}:${visit.revision}`,
      });
      if (candidate) out.push(candidate);
    }
    for (const row of await this.appointments(ctx.userId)) {
      const day = viewDay(row.occurredOn);
      if (!day) continue;
      const ahead = Math.floor((day.getTime() - today) / 86_400_000);
      if (ahead < 0 || ahead > AHEAD_DAYS) continue;
      const candidate = tryBuild({
        kind: 'APPOINTMENT_PREP', subjectKey: `appointment:${row.id}`, supportClass: 'CONFIRMED_RECORD', support: [{ type: 'EVENT', id: row.id, revision: row.revision }],
        validFrom: ctx.now, validUntil: new Date(day.getTime() + 86_400_000), whyCode: 'APPOINTMENT_ADDED', params: { date: isoDate(day) },
        signals: { strength: 90, novelty: 80, actionability: 95, ageDays: 0 }, inputKey: `${row.id}:${row.revision ?? 0}`,
      });
      if (candidate) out.push(candidate);
    }
    return out;
  }

  async states(userId: string, support: readonly SupportRef[]): Promise<Map<string, RefState>> {
    const out = new Map<string, RefState>();
    if (support.some((ref) => ref.type === 'EVENT')) {
      const rows = await this.appointments(userId);
      for (const [key, state] of statesFromList(support, 'EVENT', new Map(rows.map((row) => [row.id, { revision: row.revision }])))) out.set(key, state);
    }
    const visits = support.filter((ref) => ref.type === 'APPOINTMENT');
    if (visits.length > 0) {
      const revisions = await this.visits.revisions(userId, visits.map((ref) => ref.id));
      for (const [key, state] of statesFromList(support, 'APPOINTMENT', new Map([...revisions].map(([id, revision]) => [id, { revision }])))) out.set(key, state);
    }
    return out;
  }
}
