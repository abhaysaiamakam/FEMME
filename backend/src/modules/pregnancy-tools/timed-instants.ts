import { BadRequestException } from '@nestjs/common';

const SKEW_MS = 5 * 60_000;

/** Parses two instants of a timed record: a real ISO instant each, not in the future (a few minutes of clock difference allowed), the end not before the start, and no longer than the engineering limit. */
export function timedRange(startedAt: string, endedAt: string, now: Date, maxMinutes: number): { startedAt: Date; endedAt: Date } {
  const start = new Date(startedAt);
  const end = new Date(endedAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(startedAt) || !/^\d{4}-\d{2}-\d{2}T/.test(endedAt)) throw new BadRequestException('startedAt and endedAt must be ISO date-times');
  if (start.getUTCFullYear() < 1900) throw new BadRequestException('startedAt must not be before 1900');
  if (end.getTime() < start.getTime()) throw new BadRequestException('endedAt cannot be earlier than startedAt');
  if (end.getTime() > now.getTime() + SKEW_MS) throw new BadRequestException('endedAt must not be in the future');
  if (end.getTime() - start.getTime() > maxMinutes * 60_000) throw new BadRequestException(`A single timed record cannot last more than ${maxMinutes} minutes`);
  return { startedAt: start, endedAt: end };
}
