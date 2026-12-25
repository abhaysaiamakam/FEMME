import { BadRequestException, ConflictException, ForbiddenException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type DuplicateDecision } from '../../generated/prisma/client.js';
import { AccessControlService } from '../access-control/access-control.service.js';
import type { AuthorizationAction } from '../access-control/types/authorization.types.js';
import { AuditService } from '../audit/audit.service.js';
import { TABLE_REGISTRY, type HealthRecordEntry } from '../health-records/health-record-registry.js';
import { preferenceTimeZone } from '../health-records/record-dates.js';
import { withRevisionMarker } from '../health-records/record-markers.js';
import { DUPLICATE_RULES, DUPLICATE_RULES_VERSION, isPossibleDuplicate, pagePairs, type DuplicateType, type Pair } from './duplicate-rules.js';
import { DUPLICATE_SOURCES, MAX_RECORDS_COMPARED, type LoadedItem } from './duplicate-sources.js';
import type { CreateDuplicateDecisionDto } from './dto/create-duplicate-decision.dto.js';
import type { ListDuplicateDecisionsDto } from './dto/list-duplicate-decisions.dto.js';
import type { ListDuplicatesDto } from './dto/list-duplicates.dto.js';
import { IMPORT_SOURCE, isSetAsideType, type SetAsideType } from './reconciliation-eligibility.js';
import { hasSetAsideDuplicate, keptRowNames, lockRecords, restore, rowsOf, setAside } from './set-aside.js';

const DEFAULT_PAGE = 20;
const OPERATIONS = { KEEP_BOTH: 'duplicate_keep_both', SAME_THING: 'duplicate_same_thing', DISCARD_IMPORT: 'duplicate_discard_import' } as const;

const pairKey = (first: string, second: string) => `${first}~${second}`;
/** A decision is about the two records as they were: any later change makes the pair open again. */
const decidedKey = (first: string, second: string, firstVersion: number, secondVersion: number) => `${first}~${second}~${firstVersion}~${secondVersion}`;
const sidesOf = (pair: Pair) => [pair.first as LoadedItem, pair.second as LoadedItem] as const;
const keyOfPair = (pair: Pair) => {
  const [a, b] = sidesOf(pair);
  return decidedKey(a.id, b.id, a.version, b.version);
};
const keyOfDecision = (row: DuplicateDecision) => decidedKey(row.firstId, row.secondId, row.firstVersion, row.secondVersion);

const conflict = (error: string, message: string) => new ConflictException({ statusCode: HttpStatus.CONFLICT, error, message });

const setAsideIdOf = (row: { firstId: string; secondId: string; keptId: string | null }) => (row.keptId === null ? null : row.keptId === row.firstId ? row.secondId : row.firstId);

/** What may be done with this pair (plan §3.3). The action itself checks again. */
function actionsFor(type: DuplicateType, pair: Pair, kept: ReadonlySet<string>) {
  const sides = sidesOf(pair);
  // A record that another is set aside for cannot itself be set aside (no chains).
  const movable = isSetAsideType(type) ? sides.filter((side) => !kept.has(side.id)) : [];
  return [
    'KEEP_BOTH' as const,
    ...(movable.length > 0 ? ['SAME_THING' as const] : []),
    ...(movable.some((side) => side.shown.source === IMPORT_SOURCE) ? ['DISCARD_IMPORT' as const] : []),
  ];
}

const decisionResponse = (row: DuplicateDecision, appliesNow: boolean) => ({
  id: row.id,
  type: row.recordType,
  recordIds: [row.firstId, row.secondId],
  choice: row.choice,
  ...(row.keptId === null ? {} : { keptId: row.keptId, setAsideId: setAsideIdOf(row) }),
  decidedAt: row.decidedAt,
  undoneAt: row.undoneAt,
  /** False once undone, or once either record has gone. "Keep both" also ends when a record changes. */
  appliesNow,
});

/**
 * Possible duplicates and her decisions about them (M2.4, D1, plan §3.4). Candidates are worked out when asked; only
 * decisions are stored, in a log. Every operation names the subject and records the actor, who today must be the
 * subject (ADR-070; guardians arrive with M12.6). The only change ever made to a record is setting it aside or restoring
 * it, on her instruction (set-aside.ts); no value is changed and nothing is deleted.
 */
@Injectable()
export class DuplicatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly auditService: AuditService,
  ) {}

  async list(actorId: string, subjectId: string, query: ListDuplicatesDto) {
    const type: DuplicateType = query.type;
    const { loaded, decided, kept } = await this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, actorId, subjectId, type, 'READ', subjectId);
      return {
        loaded: await this.load(tx, subjectId, type),
        decided: await tx.duplicateDecision.findMany({ where: { userId: subjectId, recordType: type, choice: 'KEEP_BOTH', undoneAt: null } }),
        kept: isSetAsideType(type) ? await keptRowNames(tx, type, subjectId) : new Set<string>(),
      };
    });

    const closed = new Set(decided.map(keyOfDecision));
    const limit = query.limit ?? DEFAULT_PAGE;
    const found = pagePairs(type, loaded.items, {
      limit,
      cursor: query.cursor,
      // The cursor is looked up among all pairs, so that deciding the last pair of a page does not lose her place.
      isOpen: (pair) => {
        const [a, b] = sidesOf(pair);
        return !a.setAside && !b.setAside && (closed.size === 0 || !closed.has(keyOfPair(pair)));
      },
    });
    if (!found.cursorFound) throw new BadRequestException('The pagination cursor is invalid');
    const { pairs: page, truncated } = found;
    const last = page[page.length - 1];

    return {
      type,
      rule: { name: DUPLICATE_RULES[type].name, version: DUPLICATE_RULES_VERSION },
      data: page.map((pair) => ({ records: sidesOf(pair).map((side) => withRevisionMarker(side.shown as never)), availableActions: actionsFor(type, pair, kept) })),
      nextCursor: found.more && last ? pairKey(last.first.id, last.second.id) : null,
      /** True when there was too much to compare completely; the list may then be missing pairs. */
      truncated: truncated || loaded.read > MAX_RECORDS_COMPARED,
    };
  }

  /**
   * "Keep both", "same thing" or "discard the import". Only for a pair that is a possible duplicate now; asking again
   * returns the standing decision.
   */
  async decide(actorId: string, subjectId: string, dto: CreateDuplicateDecisionDto) {
    const type: DuplicateType = dto.type;
    const [firstId, secondId] = [...dto.recordIds].sort((a, b) => (a < b ? -1 : 1));
    const keptId = dto.keptId ?? null;
    if (dto.choice === 'KEEP_BOTH' ? keptId !== null : keptId !== firstId && keptId !== secondId) {
      throw new BadRequestException(dto.choice === 'KEEP_BOTH' ? '"Keep both" takes no record to keep' : 'keptId must be one of the two records');
    }
    const setAsideId = setAsideIdOf({ firstId, secondId, keptId });

    const run = () => this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, actorId, subjectId, type, dto.choice === 'KEEP_BOTH' ? 'CREATE' : 'UPDATE', subjectId);
      const eligible = isSetAsideType(type) ? type : null;
      if (dto.choice !== 'KEEP_BOTH' && !eligible) {
        throw conflict('SAME_THING_NOT_AVAILABLE', 'For this kind of record only "keep both" is available');
      }
      // Both records are locked before anything about them is read, so what is checked is what is changed.
      if (eligible) await lockRecords(tx, eligible, subjectId, [firstId, secondId]);

      const standing = await tx.duplicateDecision.findMany({ where: { userId: subjectId, recordType: type, firstId, secondId, undoneAt: null } });
      for (const decision of standing) {
        // Repeating "same thing": the set-aside record is no longer a candidate, so the standing decision answers.
        if (decision.choice !== 'KEEP_BOTH' && decision.choice === dto.choice && decision.keptId === keptId && eligible && (await this.stillSetAside(tx, eligible, subjectId, decision))) {
          return decisionResponse(decision, true);
        }
      }

      const { items } = await this.load(tx, subjectId, type);
      const first = items.find((item) => item.id === firstId);
      const second = items.find((item) => item.id === secondId);
      // A record that is not hers answers exactly as one that does not exist.
      if (!first || !second || first.setAside || second.setAside || !isPossibleDuplicate(type, first, second)) {
        throw conflict('NOT_A_CURRENT_CANDIDATE', 'These two records are not a possible duplicate now');
      }
      const pair = { userId: subjectId, recordType: type, firstId, secondId, firstVersion: first.version, secondVersion: second.version };
      const current = standing.find((decision) => decision.choice === 'KEEP_BOTH' && decision.firstVersion === first.version && decision.secondVersion === second.version);
      if (current) {
        if (dto.choice === 'KEEP_BOTH') return decisionResponse(current, true);
        throw conflict('ALREADY_DECIDED', 'You chose to keep both. Undo that decision first');
      }

      if (dto.choice !== 'KEEP_BOTH') {
        const aside = await rowsOf(tx, eligible!, subjectId, setAsideId!);
        const kept = await rowsOf(tx, eligible!, subjectId, keptId!);
        // Import provenance is only ever what is stored on the record now (plan §3.3.1).
        if (dto.choice === 'DISCARD_IMPORT' && (setAsideId === first.id ? first : second).shown.source !== IMPORT_SOURCE) {
          throw conflict('NOT_AN_IMPORTED_RECORD', 'Only an imported record can be discarded as an import');
        }
        if (await hasSetAsideDuplicate(tx, eligible!, aside)) {
          throw conflict('HAS_SET_ASIDE_DUPLICATE', 'Another record is set aside for this one. Restore it first');
        }
        await setAside(tx, eligible!, actorId, aside, kept);
      }

      const decision = await tx.duplicateDecision.create({ data: { ...pair, actorId, choice: dto.choice, keptId } });
      await this.audit(tx, actorId, AuditAction.CREATE, decision, OPERATIONS[dto.choice]);
      return decisionResponse(decision, true);
    });

    try {
      return await run();
    } catch (error) {
      // Two identical requests at once: the database lets one in, the other reads it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return run();
      throw error;
    }
  }

  /** Her decisions of one type, newest first, so that any of them can be undone. */
  async listDecisions(actorId: string, subjectId: string, query: ListDuplicateDecisionsDto) {
    const type: DuplicateType = query.type;
    const limit = query.limit ?? DEFAULT_PAGE;
    const { rows, loaded } = await this.prisma.$transaction(async (tx) => {
      await this.authorize(tx, actorId, subjectId, type, 'READ', subjectId);
      const where = { userId: subjectId, recordType: type };
      if (query.cursor !== undefined && !(await tx.duplicateDecision.findFirst({ where: { ...where, id: query.cursor }, select: { id: true } }))) {
        throw new BadRequestException('The pagination cursor is invalid');
      }
      return {
        rows: await tx.duplicateDecision.findMany({
          where,
          orderBy: [{ decidedAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
          ...(query.cursor !== undefined ? { cursor: { id: query.cursor }, skip: 1 } : {}),
        }),
        loaded: await this.load(tx, subjectId, type),
      };
    });

    const versions = new Map(loaded.items.map((item) => [item.id, item.version]));
    const aside = new Set(loaded.items.filter((item) => item.setAside).map((item) => item.id));
    const applies = (row: DuplicateDecision) => {
      if (row.undoneAt !== null) return false;
      if (row.choice === 'KEEP_BOTH') return versions.get(row.firstId) === row.firstVersion && versions.get(row.secondId) === row.secondVersion;
      return versions.has(row.keptId!) && aside.has(setAsideIdOf(row)!);
    };
    const data = rows.slice(0, limit).map((row) => decisionResponse(row, applies(row)));
    return { data, nextCursor: rows.length > limit ? data[data.length - 1].id : null };
  }

  /**
   * Marks a decision undone, restoring the record it set aside; the log keeps it. Undoing again changes nothing.
   */
  async undo(actorId: string, subjectId: string, decisionId: string) {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.duplicateDecision.findFirst({ where: { id: decisionId, userId: subjectId } });
      if (!found || actorId !== subjectId) throw new NotFoundException('Decision not found');
      await this.authorize(tx, actorId, subjectId, found.recordType, 'UPDATE', found.id);
      const type: DuplicateType = found.recordType;
      const eligible = found.choice !== 'KEEP_BOTH' && isSetAsideType(type) ? type : null;
      // Same order as deciding (records first, then the log), so the two cannot deadlock.
      if (eligible) await lockRecords(tx, eligible, subjectId, [found.firstId, found.secondId]);
      const changed = await tx.duplicateDecision.updateMany({ where: { id: found.id, undoneAt: null }, data: { undoneAt: new Date(), undoneById: actorId } });
      const decision = await tx.duplicateDecision.findUniqueOrThrow({ where: { id: found.id } });
      if (changed.count === 1) {
        const restored = eligible
          ? await restore(tx, eligible, actorId, await rowsOf(tx, eligible, subjectId, setAsideIdOf(decision)!), await rowsOf(tx, eligible, subjectId, decision.keptId!))
          : false;
        await this.audit(tx, actorId, AuditAction.UPDATE, decision, restored ? 'duplicate_record_restored' : 'duplicate_decision_undone');
      }
      return decisionResponse(decision, false);
    });
  }

  private async stillSetAside(tx: Prisma.TransactionClient, type: SetAsideType, subjectId: string, decision: DuplicateDecision) {
    const aside = await rowsOf(tx, type, subjectId, setAsideIdOf(decision)!);
    const kept = new Set((await rowsOf(tx, type, subjectId, decision.keptId!)).map((row) => row.id));
    return aside.length > 0 && aside.every((row) => row.duplicateOfId !== null && kept.has(row.duplicateOfId));
  }

  private async authorize(tx: Prisma.TransactionClient, actorId: string, subjectId: string, type: DuplicateType, action: AuthorizationAction, resourceId: string) {
    const entry = TABLE_REGISTRY[DUPLICATE_RULES[type].table] as HealthRecordEntry;
    const decision = actorId === subjectId
      ? await this.accessControl.authorize(tx, {
          actorId, ownerId: subjectId, resourceType: 'DUPLICATE_CANDIDATES', resourceId, action,
          requiredScopes: [...new Set([entry.permissionScope, ...(entry.rowScopes?.extraScopes ?? [])])],
          purpose: 'PERSONAL_HEALTH_MANAGEMENT',
        })
      : { authorized: false as const };
    if (!decision.authorized) throw new ForbiddenException('Unable to access possible duplicates');
  }

  private async load(tx: Prisma.TransactionClient, subjectId: string, type: DuplicateType) {
    return DUPLICATE_SOURCES[type](tx, subjectId, await preferenceTimeZone(tx, subjectId));
  }

  /** Ids only. The audit table gains a subject column in M2.7 (ADR-070); until then the subject is in the metadata. */
  private audit(tx: Prisma.TransactionClient, actorId: string, action: AuditAction, decision: DuplicateDecision, operation: string) {
    return this.auditService.record(
      {
        subjectId: decision.userId,
        actorId,
        action,
        resourceType: 'DUPLICATE_DECISION',
        resourceId: decision.id,
        metadata: { operation, subjectId: decision.userId, actorId, recordType: decision.recordType, recordIds: [decision.firstId, decision.secondId], choice: decision.choice, ...(decision.keptId === null ? {} : { keptId: decision.keptId }) },
      },
      tx,
    );
  }
}
