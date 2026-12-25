import { createHash } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  HttpStatus,
  Injectable,
  UnprocessableEntityException,
  applyDecorators,
} from '@nestjs/common';
import { ApiBadRequestResponse, ApiConflictResponse, ApiHeader, ApiQuery, ApiUnprocessableEntityResponse } from '@nestjs/swagger';
import type { Request } from 'express';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { offlineChange } from './offline-change.js';
import { OFFLINE_WINDOW_MS, type OfflineRequest } from './offline-operation.js';

/**
 * Idempotency keys for patient health-record creates (M2.6, OPS-002,
 * ADR-054, plan §4).
 *
 * The claim is one `IdempotencyRecord` row written in the create's own
 * transaction (`record`), so a failed create leaves no claim and is never
 * replayed. A replay returns the **current** resource through the route's
 * normal read path, which authorises again; no response body is stored.
 */
export const IDEMPOTENCY_HEADER = 'idempotency-key';
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const KEY_FORMAT = /^[A-Za-z0-9_-]{16,128}$/;

/** Tables a replay may point at, with how to tell whether the resource still exists. */
const RESOURCE_EXISTS: Record<string, (db: PrismaService, id: string) => Promise<number>> = {
  CycleRecord: (db, id) => db.cycleRecord.count({ where: { id } }),
  ExportRequest: (db, id) => db.exportRequest.count({ where: { id } }),
  DeletionRequest: (db, id) => db.deletionRequest.count({ where: { id } }),
  TryingPeriod: (db, id) => db.tryingPeriod.count({ where: { id } }),
  LifeStageEntry: (db, id) => db.lifeStageEntry.count({ where: { id } }),
  PregnancyDating: (db, id) => db.pregnancyDating.count({ where: { id } }),
  Appointment: (db, id) => db.appointment.count({ where: { id } }),
  MovementSession: (db, id) => db.movementSession.count({ where: { id } }),
  FeedingEntry: (db, id) => db.feedingEntry.count({ where: { id } }),
  Contraction: (db, id) => db.contraction.count({ where: { id } }),
  PlanItem: (db, id) => db.planItem.count({ where: { id } }),
  AppointmentNote: (db, id) => db.appointmentNote.count({ where: { id } }),
  PregnancyMilestone: (db, id) => db.pregnancyMilestone.count({ where: { id } }),
  PregnancyBodyChange: (db, id) => db.pregnancyBodyChange.count({ where: { id } }),
  PregnancyPhoto: (db, id) => db.pregnancyPhoto.count({ where: { id } }),
  PregnancyTest: (db, id) => db.pregnancyTest.count({ where: { id } }),
  AttemptDay: (db, id) => db.attemptDay.count({ where: { id } }),
  PmddDay: (db, id) => db.pmddDay.count({ where: { id } }),
  BleedingDay: (db, id) => db.bleedingDay.count({ where: { id } }),
  PainDetail: (db, id) => db.painDetail.count({ where: { id } }),
  PainDetailMedicine: (db, id) => db.painDetailMedicine.count({ where: { id } }),
  SkinHairDetail: (db, id) => db.skinHairDetail.count({ where: { id } }),
  MigraineEpisode: (db, id) => db.migraineEpisode.count({ where: { id } }),
  MigraineEpisodeMedicine: (db, id) => db.migraineEpisodeMedicine.count({ where: { id } }),
  HealthEvent: (db, id) => db.healthEvent.count({ where: { id } }),
  MedicalCondition: (db, id) => db.medicalCondition.count({ where: { id } }),
  SymptomEntry: (db, id) => db.symptomEntry.count({ where: { id } }),
  SleepEntry: (db, id) => db.sleepEntry.count({ where: { id } }),
  ActivityEntry: (db, id) => db.activityEntry.count({ where: { id } }),
  FoodEntry: (db, id) => db.foodEntry.count({ where: { id } }),
  HydrationEntry: (db, id) => db.hydrationEntry.count({ where: { id } }),
  WellbeingCheckIn: (db, id) => db.wellbeingCheckIn.count({ where: { id } }),
  JournalEntry: (db, id) => db.journalEntry.count({ where: { id } }),
  ReproductiveObservation: (db, id) => db.reproductiveObservation.count({ where: { id } }),
  Measurement: (db, id) => db.measurement.count({ where: { id } }),
  BloodPressurePair: (db, id) => db.measurement.count({ where: { pairingId: id } }),
  Medication: (db, id) => db.medication.count({ where: { id } }),
  MedicationSchedule: (db, id) => db.medicationSchedule.count({ where: { id } }),
  MedicationDoseLog: (db, id) => db.medicationDoseLog.count({ where: { id } }),
  MedicationReaction: (db, id) => db.medicationReaction.count({ where: { id } }),
  MedicalDocument: (db, id) => db.medicalDocument.count({ where: { id } }),
  Pregnancy: (db, id) => db.pregnancy.count({ where: { id } }),
  ContraceptionPeriod: (db, id) => db.contraceptionPeriod.count({ where: { id } }),
  Allergy: (db, id) => db.allergy.count({ where: { id } }),
  FamilyHistoryEntry: (db, id) => db.familyHistoryEntry.count({ where: { id } }),
  HealthGoal: (db, id) => db.healthGoal.count({ where: { id } }),
};

export type IdempotentResource = keyof typeof RESOURCE_EXISTS;

/** A validated key for one request; passed to the service so it can `record` it. */
export interface IdempotencyClaim {
  userId: string;
  routeTemplate: string;
  keyHash: string;
  requestHash: string;
  resourceType: IdempotentResource;
  /** An offline replay (M2.9): remembered for the offline window, and one id across all routes. */
  offline?: true;
  operation?: 'UPDATE' | 'DELETE';
  resultRevision?: number | null;
}

export interface IdempotentRequest {
  userId: string;
  /** Method and route template, e.g. `POST /health/medications/:medicationId/doses`. */
  routeTemplate: string;
  resourceType: IdempotentResource;
  params: Record<string, unknown>;
  /** The validated body (or, for an upload, its fields and the file's digest). */
  body: unknown;
  key: string | string[] | undefined;
  /** The key is an offline operation id (M2.9). */
  offline?: boolean;
  /** Sets `Idempotent-Replayed` on the response. */
  setHeader: (name: string, value: string) => void;
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/** JSON with object keys sorted at every level; `undefined` members dropped. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, child: unknown) => {
    if (child && typeof child === 'object' && !Array.isArray(child) && !(child instanceof Date)) {
      return Object.fromEntries(
        Object.keys(child)
          .sort()
          .map((name) => [name, (child as Record<string, unknown>)[name]]),
      );
    }
    return child;
  });
}

/**
 * Writes the claim inside the create's own transaction (a no-op without a
 * key). Expired claims of the same user are removed first, so an expired key
 * can be used again. A concurrent duplicate waits here on the unique index.
 */
export async function recordIdempotency(
  tx: Prisma.TransactionClient,
  claim: IdempotencyClaim | undefined,
  resourceId: string,
): Promise<void> {
  if (!claim) return;
  const now = new Date();
  await tx.idempotencyRecord.deleteMany({ where: { userId: claim.userId, expiresAt: { lte: now } } });
  await tx.idempotencyRecord.create({
    data: { ...claim, resourceId, createdAt: now, expiresAt: new Date(now.getTime() + (claim.offline ? OFFLINE_WINDOW_MS : IDEMPOTENCY_TTL_MS)) },
  });
}

/** Builds the request description from an authenticated Express request. */
export function idempotentRequest(
  req: Request & { user: { userId: string } },
  routeTemplate: string,
  resourceType: IdempotentResource,
  params: Record<string, unknown>,
  body: unknown,
): IdempotentRequest {
  return {
    userId: req.user.userId,
    routeTemplate,
    resourceType,
    params,
    body,
    // validated by the interceptor; an offline replay carries its own id instead of an Idempotency-Key
    key: (req as OfflineRequest).offlineOperation ?? req.headers[IDEMPOTENCY_HEADER],
    offline: (req as OfflineRequest).offlineOperation !== undefined,
    setHeader: (name, value) => {
      req.res?.setHeader(name, value);
    },
  };
}

/** OpenAPI documentation for an update or delete that may be replayed from an offline queue (M2.9). */
export const OfflineChangeable = (method: 'PATCH' | 'DELETE') =>
  applyDecorators(
    ApiHeader({ name: 'Offline-Operation', required: false, description: 'For a change replayed from an offline queue: 16–128 of [A-Za-z0-9_-], one per queued operation, remembered for 30 days. Sent again, nothing changes (Idempotent-Replayed: true).' }),
    ApiHeader({ name: 'Offline-Queued-At', required: false, description: 'With Offline-Operation: when the operation was queued, ISO 8601 with a zone. Older than 30 days is refused (SYNC_TOO_OLD).' }),
    ...(method === 'DELETE'
      ? [ApiQuery({ name: 'expectedRevision', required: false, type: Number, description: 'Required with Offline-Operation: the revision the offline copy was based on. Ignored without it.' })]
      : []),
    ApiConflictResponse({ description: 'REVISION_CONFLICT: the record changed meanwhile, nothing was done. SYNC_TOO_OLD. IDEMPOTENCY_RESOURCE_GONE: an applied update, replayed after the record was deleted.' }),
    ApiUnprocessableEntityResponse({ description: 'IDEMPOTENCY_KEY_REUSED: the operation id was used for a different change.' }),
    ApiBadRequestResponse({ description: 'OFFLINE_BASE_REVISION_REQUIRED (offline changes must say expectedRevision), OFFLINE_OPERATION_INVALID.' }),
  );

/** OpenAPI documentation for an idempotent create. */
export const IdempotentCreate = () =>
  applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: false,
      description:
        'Optional (ADR-054): 16–128 of [A-Za-z0-9_-], a new random value per create. A retry with the same key and request returns the current resource with Idempotent-Replayed: true instead of creating another; keys expire after 24 hours.',
    }),
    ApiHeader({
      name: 'Offline-Operation',
      required: false,
      description:
        'For a create replayed from an offline queue (day-to-day entries only, otherwise OFFLINE_NOT_SUPPORTED), instead of Idempotency-Key: 16–128 of [A-Za-z0-9_-], one per queued operation. Remembered for 30 days.',
    }),
    ApiHeader({ name: 'Offline-Queued-At', required: false, description: 'With Offline-Operation: when the operation was queued, ISO 8601 with a zone. Older than 30 days is refused (SYNC_TOO_OLD).' }),
    ApiUnprocessableEntityResponse({ description: 'IDEMPOTENCY_KEY_REUSED: the key was used for a different request.' }),
    ApiConflictResponse({ description: 'IDEMPOTENCY_RESOURCE_GONE: the record created with this key has since been deleted.' }),
  );

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Runs a create once per key. Without a key, `execute` runs as before.
   * `read` must be the route's normal, authorised single-record read and
   * return the same shape as the create.
   */
  async run<T>(
    request: IdempotentRequest,
    execute: (claim: IdempotencyClaim | undefined) => Promise<T>,
    read: (resourceId: string) => Promise<T>,
  ): Promise<T> {
    if (request.key === undefined) {
      return execute(undefined);
    }
    const claim = this.claimFor(request);

    const existing = await this.find(claim);
    if (existing) {
      return this.replay(existing, claim, request, read);
    }

    try {
      return await execute(claim);
    } catch (error) {
      // A concurrent request with the same key committed first: our insert
      // waited on the unique index and failed, rolling our create back.
      // Whatever the service turned that failure into, a committed claim
      // now decides the answer.
      const committed = await this.find(claim);
      if (committed) {
        return this.replay(committed, claim, request, read);
      }
      throw error;
    }
  }

  /**
   * An update or delete. An ordinary request runs as before. An offline replay (M2.9) is applied once: sent again, it
   * changes nothing and `replayed` answers; the claim is written by the change's own transaction.
   */
  async change<T>(
    req: Request & { user: { userId: string } },
    resourceType: IdempotentResource,
    resourceId: string,
    execute: () => Promise<T>,
    replayed: () => Promise<T> | T,
  ): Promise<T> {
    const offline = req as unknown as OfflineRequest;
    if (offline.offlineOperation === undefined) return execute();
    const operation = req.method === 'DELETE' ? 'DELETE' : 'UPDATE';
    const route = `${req.method} ${req.baseUrl}${(req.route as { path: string }).path}`;
    const request = idempotentRequest(req, route, resourceType, { ...req.params }, operation === 'DELETE' ? { expectedRevision: offline.offlineBaseRevision } : req.body);
    const claim = { ...this.claimFor(request), operation } as const;

    const answer = async (stored: NonNullable<Awaited<ReturnType<IdempotencyService['find']>>>) => {
      if (stored.requestHash !== claim.requestHash) this.reused();
      // a delete that was applied is simply done; an update shows the record as it is now
      if (operation === 'UPDATE' && (await RESOURCE_EXISTS[resourceType](this.prisma, resourceId)) === 0) this.gone();
      const result = await replayed();
      request.setHeader('Idempotent-Replayed', 'true');
      return result;
    };

    const existing = await this.find(claim);
    if (existing) return answer(existing);
    const change = { claim, baseRevision: offline.offlineBaseRevision!, recorded: false };
    try {
      const result = await offlineChange.run(change, execute);
      // a change that went through without its memory would be applied again on replay: never report it as protected
      if (!change.recorded) throw new Error(`Offline ${operation} of ${resourceType} was not recorded`);
      return result;
    } catch (error) {
      // the same operation committed while this one waited
      const committed = await this.find(claim);
      if (committed) return answer(committed);
      throw error;
    }
  }

  /**
   * Writes the claim inside the create's transaction. Expired claims of the
   * same user are removed first, so an expired key can be used again.
   */
  record(tx: Prisma.TransactionClient, claim: IdempotencyClaim | undefined, resourceId: string): Promise<void> {
    return recordIdempotency(tx, claim, resourceId);
  }

  private claimFor(request: IdempotentRequest): IdempotencyClaim {
    const key = request.key;
    if (typeof key !== 'string' || !KEY_FORMAT.test(key)) {
      throw new BadRequestException({
        statusCode: HttpStatus.BAD_REQUEST,
        error: 'IDEMPOTENCY_KEY_INVALID',
        message: 'Idempotency-Key must be 16 to 128 characters of letters, digits, "-" or "_".',
      });
    }
    return {
      userId: request.userId,
      routeTemplate: request.routeTemplate,
      // offline ids and ordinary keys never meet; an offline id is compared with its route, so reuse elsewhere is refused
      keyHash: sha256(request.offline ? `offline:${key}` : key),
      requestHash: sha256(canonicalJson(request.offline ? { route: request.routeTemplate, params: request.params, body: request.body } : { params: request.params, body: request.body })),
      ...(request.offline ? { offline: true as const } : {}),
      resourceType: request.resourceType,
    };
  }

  private find(claim: IdempotencyClaim) {
    return this.prisma.idempotencyRecord.findFirst({
      where: {
        userId: claim.userId,
        ...(claim.offline ? { offline: true } : { routeTemplate: claim.routeTemplate }),
        keyHash: claim.keyHash,
        expiresAt: { gt: new Date() },
      },
    });
  }

  private async replay<T>(
    stored: { requestHash: string; resourceType: string; resourceId: string },
    claim: IdempotencyClaim,
    request: IdempotentRequest,
    read: (resourceId: string) => Promise<T>,
  ): Promise<T> {
    if (stored.requestHash !== claim.requestHash) this.reused();
    // The claim belongs to this user and records the ID she created, so
    // checking existence reveals nothing to anyone else.
    const exists = RESOURCE_EXISTS[stored.resourceType];
    if (!exists || (await exists(this.prisma, stored.resourceId)) === 0) this.gone();
    const current = await read(stored.resourceId);
    request.setHeader('Idempotent-Replayed', 'true');
    return current;
  }

  private reused(): never {
    throw new UnprocessableEntityException({
      statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      error: 'IDEMPOTENCY_KEY_REUSED',
      message: 'This Idempotency-Key was already used for a different request.',
    });
  }

  private gone(): never {
    throw new ConflictException({
      statusCode: HttpStatus.CONFLICT,
      error: 'IDEMPOTENCY_RESOURCE_GONE',
      message: 'The record created with this Idempotency-Key no longer exists.',
    });
  }
}
