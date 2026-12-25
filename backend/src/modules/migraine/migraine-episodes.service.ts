import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma } from '../../generated/prisma/client.js';
import { WORKFLOW_PROVENANCE } from '../health-records/provenance.js';
import { withRevisionMarker } from '../health-records/record-markers.js';
import { preparePatientRevision } from '../health-records/record-revision.js';
import { recordIdempotency, type IdempotencyClaim } from '../idempotency/idempotency.service.js';
import { symptomEntryResponse, SymptomEntriesService } from '../symptom-entries/symptom-entries.service.js';
import type { EpisodeDetailsDto, ListEpisodesDto, LogEpisodeDto, MarkEpisodeDto, UpdateEpisodeDto } from './dto/migraine.dto.js';
import { MigraineAccessService } from './migraine-access.service.js';
import { MIGRAINE_LISTS_VERSION } from './migraine-lists.js';

type Tx = Prisma.TransactionClient;

export const HEADACHE_CODE = 'HEADACHE';
const RESOURCE = 'MIGRAINE_EPISODE';

export const episodeResponse = withRevisionMarker;

/** The detail fields she sent; a field she left out is not touched. */
function detailColumns(details: EpisodeDetailsDto | undefined) {
  return Object.fromEntries(Object.entries(details ?? {}).filter(([, value]) => value !== undefined)) as Partial<EpisodeDetailsDto>;
}

/**
 * Her migraine episodes (M10.3, D2 and D3): details attached to a headache **she** marked. Nothing here decides that a
 * headache is a migraine. Owner only: every method acts on the signed-in account's rows.
 */
@Injectable()
export class MigraineEpisodesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: MigraineAccessService,
    private readonly symptoms: SymptomEntriesService,
  ) {}

  /** A new headache and its episode in one transaction. The headache is written by the symptom service, as any other. */
  async log(userId: string, dto: LogEpisodeDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    await this.prisma.$transaction((tx) => this.access.assertOpen(tx, userId));
    const { details, ...headache } = dto;
    if (headache.termCode != null && headache.termCode !== HEADACHE_CODE) throw new BadRequestException('A migraine episode is a headache');
    let episodeId = '';
    const symptom = await this.symptoms.createSymptom(userId, { ...headache, termCode: HEADACHE_CODE }, undefined, channel, async (tx, created) => {
      const episode = await this.insert(tx, userId, created.id, details, channel);
      episodeId = episode.id;
      await recordIdempotency(tx, claim, episode.id);
    });
    return { ...symptom, migraineEpisode: await this.get(userId, episodeId) };
  }

  /** The answer to a repeated `log`: the same headache and episode. */
  async logged(userId: string, episodeId: string) {
    const episode = await this.get(userId, episodeId);
    return { ...episode.headache, migraineEpisode: episode };
  }

  /** Marks a headache she already recorded. */
  async mark(userId: string, symptomEntryId: string, dto: MarkEpisodeDto, claim?: IdempotencyClaim, channel: 'FORM' | 'TEXT' = 'FORM') {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.access.assertOpen(tx, userId);
        const [headache] = await tx.$queryRaw<Array<{ termCode: string | null; duplicateOfId: string | null }>>`
          SELECT "termCode", "duplicateOfId" FROM "SymptomEntry" WHERE "id" = ${symptomEntryId} AND "userId" = ${userId} FOR UPDATE`;
        if (!headache) throw new NotFoundException('Headache not found');
        if (headache.termCode !== HEADACHE_CODE || headache.duplicateOfId !== null) throw new BadRequestException('Only a headache can be marked as an episode');
        const episode = await this.insert(tx, userId, symptomEntryId, dto.details, channel);
        await recordIdempotency(tx, claim, episode.id);
        return this.read(tx, userId, episode.id);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('This headache is already marked');
      throw error;
    }
  }

  async get(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.assertOpen(tx, userId);
      return this.read(tx, userId, id);
    });
  }

  /** Newest headache first; a headache with no exact time comes last. */
  async list(userId: string, query: ListEpisodesDto) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.assertOpen(tx, userId);
      const limit = query.limit ?? 30;
      const rows = await tx.migraineEpisode.findMany({
        where: { userId },
        include: INCLUDE,
        orderBy: [{ symptomEntry: { startedAt: { sort: 'desc', nulls: 'last' } } }, { id: 'desc' }],
        take: limit + 1,
        ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
      });
      const data = rows.slice(0, limit).map(view);
      return { data, nextAfter: rows.length > limit ? data[data.length - 1].id : null };
    });
  }

  async update(userId: string, id: string, dto: UpdateEpisodeDto) {
    const data = detailColumns(dto.details);
    const changedFields = Object.keys(data);
    if (changedFields.length === 0) throw new BadRequestException('At least one field must be supplied');
    return this.prisma.$transaction(async (tx) => {
      await this.access.assertOpen(tx, userId);
      const existing = await this.locked(tx, userId, id);
      await preparePatientRevision(tx, { actorId: userId, existing, request: dto, changedFields });
      await tx.migraineEpisode.update({ where: { id }, data: { ...data, listsVersion: MIGRAINE_LISTS_VERSION } });
      await this.access.record(tx, userId, AuditAction.UPDATE, RESOURCE, id, 'migraine_episode_updated', changedFields);
      return this.read(tx, userId, id);
    });
  }

  /** Unmarks the episode (and its medicine links). The headache and the doses stay. */
  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.access.assertOpen(tx, userId);
      await this.locked(tx, userId, id);
      await tx.migraineEpisode.delete({ where: { id } });
      await this.access.record(tx, userId, AuditAction.DELETE, RESOURCE, id, 'migraine_episode_deleted');
      return { id, deleted: true };
    });
  }

  private async insert(tx: Tx, userId: string, symptomEntryId: string, details: EpisodeDetailsDto | undefined, channel: 'FORM' | 'TEXT' = 'FORM') {
    const columns = detailColumns(details);
    const episode = await tx.migraineEpisode.create({
      data: { ...columns, userId, symptomEntryId, listsVersion: MIGRAINE_LISTS_VERSION, ...(channel === 'TEXT' ? WORKFLOW_PROVENANCE.patientText : WORKFLOW_PROVENANCE.patientStructuredEntry) },
    });
    await this.access.record(tx, userId, AuditAction.CREATE, RESOURCE, episode.id, 'migraine_episode_created', Object.keys(columns));
    return episode;
  }

  private async locked(tx: Tx, userId: string, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "MigraineEpisode" WHERE "id" = ${id} AND "userId" = ${userId} FOR UPDATE`;
    if (rows.length === 0) throw new NotFoundException('Episode not found');
    return tx.migraineEpisode.findUniqueOrThrow({ where: { id } });
  }

  private async read(tx: Tx, userId: string, id: string) {
    const row = await tx.migraineEpisode.findFirst({ where: { id, userId }, include: INCLUDE });
    if (!row) throw new NotFoundException('Episode not found');
    return view(row);
  }
}

const INCLUDE = { symptomEntry: true, medicines: { orderBy: { createdAt: 'asc' } } } satisfies Prisma.MigraineEpisodeInclude;

function view(row: Prisma.MigraineEpisodeGetPayload<{ include: typeof INCLUDE }>) {
  const { symptomEntry, medicines, ...episode } = row;
  return { ...withRevisionMarker(episode), headache: symptomEntryResponse(symptomEntry), medicines: medicines.map(withRevisionMarker) };
}
