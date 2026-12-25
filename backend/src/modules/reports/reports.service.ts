import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { PrismaService } from '../../database/prisma/prisma.service.js';
import { AuditAction, Prisma, type ReportDraft } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { STORAGE_DELETE_EVENT } from '../data-rights/deletion/deletion.constants.js';
import { ExperienceContextService } from '../experience/experience-context.service.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { LocalPrivateStorageService } from '../private-storage/local-private-storage.service.js';
import { ReportAssemblyService, type Selection } from './report-assembly.service.js';
import { isReportLanguage } from './report-labels.js';
import { LIMITS, PURPOSES, PURPOSE_SECTIONS, SECTION_CATALOGUE, SECTION_KEYS, hashOf, itemKeys, plainWords, type Purpose, type ReportLanguage, type ReportModel, type SectionKey } from './report-model.js';
import { ReportTooLong, renderReport } from './report-renderer.js';

export const REPORT_QUEUE = 'reports';
const DAY = 86_400_000;
const DRAFT_LIFE_DAYS = 7;
const MAX_ARTEFACTS = 20;
const MAX_DRAFTS = 20;

export interface CreateInput { purpose: Purpose; sections?: SectionKey[]; from?: string; to?: string; language?: string; includeIdentity?: boolean; includeLoss?: boolean; reason?: string; questions?: string[]; appointmentDate?: string }
export interface UpdateInput { expectedVersion: number; sections?: SectionKey[]; from?: string | null; to?: string | null; language?: string; includeIdentity?: boolean; includeLoss?: boolean; reason?: string | null; questions?: string[]; appointmentDate?: string | null; remove?: string[]; restore?: string[] }

const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

/**
 * The life of a report (M9.3 R3 to R5; CLN-040, CLN-041): a draft she shapes, a preview she can cut from, an approval that names the exact content, a
 * render from that content alone, and a kept copy that never changes. Owner only; another woman's draft or report is "not found".
 */
@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly assembly: ReportAssemblyService,
    private readonly experience: ExperienceContextService,
    private readonly storage: LocalPrivateStorageService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    @InjectQueue(REPORT_QUEUE) private readonly queue: Queue,
  ) {}

  /** What she can choose, and what each purpose starts with. */
  catalogue() {
    return {
      purposes: PURPOSES.map((purpose) => ({ purpose, sections: PURPOSE_SECTIONS[purpose] })),
      sections: SECTION_KEYS.map((key) => ({ key, ...SECTION_CATALOGUE[key] })),
      limits: LIMITS,
      draftLifeDays: DRAFT_LIFE_DAYS,
      notAvailable: ['PRIVATE_ANSWERS', 'MOOD_AND_WELLBEING_NOTES', 'JOURNAL'],
    };
  }

  private async audited(userId: string, operation: string, resourceId: string): Promise<void> {
    try {
      await this.audit.record({ subjectId: userId, actorId: userId, action: AuditAction.UPDATE, resourceType: 'REPORT', resourceId, metadata: { op: operation } });
    } catch { /* a courtesy to her: the change itself is already made */ }
  }

  private selectionOf(raw: unknown): Selection {
    return raw as Selection;
  }

  private view(row: ReportDraft, model: ReportModel | null) {
    return { id: row.id, purpose: row.purpose, status: row.status, version: row.version, selection: row.selection, modelHash: row.modelHash, approvedHash: row.approvedHash, approvedAt: row.approvedAt, expiresAt: row.expiresAt, failureCode: row.failureCode, preview: model, removable: model ? itemKeys(model) : [] };
  }

  async create(userId: string, input: CreateInput) {
    if (!(PURPOSES as readonly string[]).includes(input.purpose)) throw new BadRequestException('That kind of report is not known.');
    const live = await this.prisma.reportDraft.count({ where: { userId, status: { in: ['DRAFT', 'APPROVED', 'RENDERING'] } } });
    if (live >= MAX_DRAFTS) throw new ConflictException('There are already many reports in progress. Finish or discard some first.');
    const exp = await this.experience.read(userId);
    const sections = (input.sections ?? [...PURPOSE_SECTIONS[input.purpose]]).filter((key) => (SECTION_KEYS as readonly string[]).includes(key));
    if (sections.length === 0 || sections.length > LIMITS.selectedSections) throw new BadRequestException('Choose between one and twenty sections.');
    if ((input.from && !isDay(input.from)) || (input.to && !isDay(input.to))) throw new BadRequestException('A date must be written as YYYY-MM-DD.');
    if (input.appointmentDate && !isDay(input.appointmentDate)) throw new BadRequestException('A date must be written as YYYY-MM-DD.');
    if ((input.questions?.length ?? 0) > LIMITS.questions) throw new BadRequestException(`At most ${LIMITS.questions} questions.`);
    const language: ReportLanguage = input.language && isReportLanguage(input.language) ? input.language : isReportLanguage(exp.language) ? exp.language : 'en';
    const now = new Date();
    const from = input.from ?? new Date(now.getTime() - 365 * DAY).toISOString().slice(0, 10);
    const selection: Selection = {
      purpose: input.purpose, sections, range: { from, to: input.to ?? null }, language, includeIdentity: input.includeIdentity ?? true, includeLoss: input.includeLoss ?? false,
      reason: input.reason ? plainWords(input.reason, LIMITS.herWords) : null, questions: (input.questions ?? []).map((q) => plainWords(q, LIMITS.questionChars)).filter(Boolean), appointmentDate: input.appointmentDate ?? null, removed: [],
    };
    const model = await this.assembly.assemble(userId, selection, now);
    const row = await this.prisma.reportDraft.create({ data: { userId, purpose: input.purpose, selection: selection as unknown as Prisma.InputJsonValue, model: model as unknown as Prisma.InputJsonValue, modelHash: hashOf(model), expiresAt: new Date(now.getTime() + DRAFT_LIFE_DAYS * DAY) } });
    await this.audited(userId, 'REPORT_DRAFT_CREATED', row.id);
    return this.view(row, model);
  }

  private async owned(userId: string, id: string): Promise<ReportDraft> {
    const row = await this.prisma.reportDraft.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('That report was not found.');
    if (row.status === 'DRAFT' && row.expiresAt.getTime() <= Date.now()) {
      await this.prisma.reportDraft.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'EXPIRED', model: Prisma.DbNull } });
      return (await this.prisma.reportDraft.findFirstOrThrow({ where: { id } }));
    }
    return row;
  }

  async get(userId: string, id: string) {
    const row = await this.owned(userId, id);
    return this.view(row, row.model as unknown as ReportModel | null);
  }

  async list(userId: string) {
    const [drafts, artefacts] = await Promise.all([
      this.prisma.reportDraft.findMany({ where: { userId, status: { in: ['DRAFT', 'APPROVED', 'RENDERING', 'FAILED'] }, expiresAt: { gt: new Date() } }, orderBy: { updatedAt: 'desc' }, take: 50, select: { id: true, purpose: true, status: true, version: true, expiresAt: true, updatedAt: true, failureCode: true } }),
      this.prisma.reportArtefact.findMany({ where: { userId }, orderBy: { generatedAt: 'desc' }, take: 50, select: { id: true, purpose: true, language: true, pageCount: true, sizeBytes: true, generatedAt: true, modelHash: true, pdfSha256: true } }),
    ]);
    return { drafts, reports: artefacts };
  }

  /** She changes what goes in, or removes or restores items; the content and its hash are made again (CLN-040). */
  async update(userId: string, id: string, input: UpdateInput) {
    const row = await this.owned(userId, id);
    if (row.status !== 'DRAFT') throw new ConflictException('A report that was approved cannot be changed. Make a new one.');
    if (row.version !== input.expectedVersion) throw new ConflictException('This report changed since you looked at it.');
    const current = this.selectionOf(row.selection);
    const next: Selection = { ...current };
    if (input.sections) {
      const sections = input.sections.filter((key) => (SECTION_KEYS as readonly string[]).includes(key));
      if (sections.length === 0 || sections.length > LIMITS.selectedSections) throw new BadRequestException('Choose between one and twenty sections.');
      next.sections = sections;
    }
    if (input.from !== undefined) { if (input.from !== null && !isDay(input.from)) throw new BadRequestException('A date must be written as YYYY-MM-DD.'); next.range = { ...next.range, from: input.from }; }
    if (input.to !== undefined) { if (input.to !== null && !isDay(input.to)) throw new BadRequestException('A date must be written as YYYY-MM-DD.'); next.range = { ...next.range, to: input.to }; }
    if (input.language !== undefined) { if (!isReportLanguage(input.language)) throw new BadRequestException('That language is not offered.'); next.language = input.language; }
    if (input.includeIdentity !== undefined) next.includeIdentity = input.includeIdentity;
    if (input.includeLoss !== undefined) next.includeLoss = input.includeLoss;
    if (input.reason !== undefined) next.reason = input.reason ? plainWords(input.reason, LIMITS.herWords) : null;
    if (input.questions !== undefined) { if (input.questions.length > LIMITS.questions) throw new BadRequestException(`At most ${LIMITS.questions} questions.`); next.questions = input.questions.map((q) => plainWords(q, LIMITS.questionChars)).filter(Boolean); }
    if (input.appointmentDate !== undefined) { if (input.appointmentDate !== null && !isDay(input.appointmentDate)) throw new BadRequestException('A date must be written as YYYY-MM-DD.'); next.appointmentDate = input.appointmentDate; }
    const removed = new Set(current.removed);
    for (const key of input.remove ?? []) if (typeof key === 'string' && key.length <= 160) removed.add(key);
    for (const key of input.restore ?? []) removed.delete(key);
    next.removed = [...removed].slice(0, 2000);
    const model = await this.assembly.assemble(userId, next);
    const changed = await this.prisma.reportDraft.updateMany({
      where: { id, userId, status: 'DRAFT', version: row.version },
      data: { selection: next as unknown as Prisma.InputJsonValue, model: model as unknown as Prisma.InputJsonValue, modelHash: hashOf(model), version: { increment: 1 }, expiresAt: new Date(Date.now() + DRAFT_LIFE_DAYS * DAY) },
    });
    if (changed.count === 0) throw new ConflictException('This report changed since you looked at it.');
    await this.audited(userId, 'REPORT_DRAFT_EDITED', id);
    return this.get(userId, id);
  }

  /** The draft as a PDF marked DRAFT, made from the content she sees now, never stored. */
  async previewPdf(userId: string, id: string): Promise<Buffer> {
    const row = await this.owned(userId, id);
    if (row.status !== 'DRAFT' || !row.model) throw new ConflictException('There is no preview of this report any more.');
    const rendered = await renderReport(row.model as unknown as ReportModel, { reportId: row.id, hash: row.modelHash ?? '', draft: true });
    return rendered.buffer;
  }

  /** Approval names the content: if it changed since she looked, it is refused (CLN-040). Approving again is harmless. */
  async approve(userId: string, id: string, input: { modelHash: string; expectedVersion?: number }) {
    const row = await this.owned(userId, id);
    if (row.status !== 'DRAFT') {
      if (row.approvedHash === input.modelHash && ['APPROVED', 'RENDERING', 'READY'].includes(row.status)) return this.get(userId, id);
      throw new ConflictException('That report can no longer be approved.');
    }
    if (!row.model || !row.modelHash || row.modelHash !== input.modelHash) throw new ConflictException({ statusCode: 409, error: 'REPORT_CHANGED', message: 'The report changed since you looked at it. Look at it again before approving.' });
    if (input.expectedVersion !== undefined && input.expectedVersion !== row.version) throw new ConflictException('This report changed since you looked at it.');
    const model = row.model as unknown as ReportModel;
    if (hashOf(model) !== input.modelHash) throw new ConflictException({ statusCode: 409, error: 'REPORT_CHANGED', message: 'The report changed since you looked at it.' });
    const done = await this.prisma.reportDraft.updateMany({ where: { id, userId, status: 'DRAFT', version: row.version, modelHash: input.modelHash }, data: { status: 'APPROVED', approvedHash: input.modelHash, approvedAt: new Date(), version: { increment: 1 } } });
    if (done.count === 0) throw new ConflictException('This report changed since you looked at it.');
    await this.audited(userId, 'REPORT_APPROVED', id);
    await this.queue.add('render', { draftId: id }, { jobId: `report-render-${id}`, attempts: 2, backoff: { type: 'exponential', delay: 15_000 }, removeOnComplete: 100, removeOnFail: 100 });
    return this.get(userId, id);
  }

  /** Renders the approved content and keeps it. Only the model whose hash she approved is ever drawn (CLN-041); a failure leaves no file. */
  async render(draftId: string): Promise<'READY' | 'SKIPPED' | 'FAILED'> {
    const claimed = await this.prisma.reportDraft.updateMany({ where: { id: draftId, status: 'APPROVED' }, data: { status: 'RENDERING' } });
    if (claimed.count === 0) return 'SKIPPED';
    const row = await this.prisma.reportDraft.findUniqueOrThrow({ where: { id: draftId } });
    const fail = async (code: string): Promise<'FAILED'> => { await this.prisma.reportDraft.updateMany({ where: { id: draftId }, data: { status: 'FAILED', failureCode: code } }); return 'FAILED'; };
    const model = row.model as unknown as ReportModel | null;
    if (!model || !row.approvedHash || hashOf(model) !== row.approvedHash) return fail('CONTENT_NOT_APPROVED');
    const count = await this.prisma.reportArtefact.count({ where: { userId: row.userId } });
    if (count >= MAX_ARTEFACTS) return fail('TOO_MANY_REPORTS');
    let storageKey: string | null = null;
    try {
      const rendered = await Promise.race([renderReport(model, { reportId: row.id, hash: row.approvedHash, draft: false }), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('REPORT_TIMEOUT')), 60_000))]);
      if (rendered.buffer.length > 15 * 1024 * 1024) return fail('REPORT_TOO_LARGE');
      const stored = await this.storage.storeReport(Readable.from(rendered.buffer));
      storageKey = stored.storageKey;
      const sha = createHash('sha256').update(rendered.buffer).digest('hex');
      await this.prisma.$transaction(async (tx) => {
        await tx.reportArtefact.create({ data: { userId: row.userId, draftId: row.id, modelHash: row.approvedHash as string, pdfSha256: sha, sizeBytes: rendered.buffer.length, pageCount: rendered.pageCount, language: model.language, storageKey: stored.storageKey, purpose: row.purpose } });
        await tx.reportDraft.update({ where: { id: row.id }, data: { status: 'READY', model: Prisma.DbNull, failureCode: null } });
      });
      return 'READY';
    } catch (error) {
      if (storageKey) await this.storage.deleteReport(storageKey).catch(() => undefined);
      const message = error instanceof Error ? error.message : 'unknown';
      this.logger.warn({ msg: 'report render failed', code: error instanceof ReportTooLong ? 'REPORT_TOO_LONG' : message.slice(0, 40) });
      return fail(error instanceof ReportTooLong ? 'REPORT_TOO_LONG' : message === 'REPORT_TIMEOUT' ? 'REPORT_TIMEOUT' : 'RENDER_FAILED');
    }
  }

  /** The report as approved, checked against its checksum before she gets it (CLN-041). */
  async download(userId: string, artefactId: string): Promise<{ buffer: Buffer; sha256: string; filename: string }> {
    const artefact = await this.prisma.reportArtefact.findFirst({ where: { id: artefactId, userId } });
    if (!artefact) throw new NotFoundException('That report was not found.');
    const chunks: Buffer[] = [];
    for await (const chunk of await this.storage.openReportStream(artefact.storageKey)) chunks.push(Buffer.from(chunk as Buffer));
    const buffer = Buffer.concat(chunks);
    if (createHash('sha256').update(buffer).digest('hex') !== artefact.pdfSha256) throw new ConflictException({ statusCode: 409, error: 'REPORT_DAMAGED', message: 'This report could not be checked, so it was not given. Make a new one.' });
    await this.audited(userId, 'REPORT_DOWNLOADED', artefactId);
    return { buffer, sha256: artefact.pdfSha256, filename: `femme-summary-${artefact.generatedAt.toISOString().slice(0, 10)}-${artefact.id.slice(-6)}.pdf` };
  }

  async removeReport(userId: string, artefactId: string): Promise<void> {
    const artefact = await this.prisma.reportArtefact.findFirst({ where: { id: artefactId, userId } });
    if (!artefact) throw new NotFoundException('That report was not found.');
    const object = artefact.storageKey.replace(/^reports\//, '').replace(/\.pdf$/, '');
    await this.prisma.$transaction(async (tx) => {
      await tx.reportArtefact.delete({ where: { id: artefactId } });
      await this.outbox.enqueue(tx, { type: STORAGE_DELETE_EVENT, dedupeKey: `report-${artefactId}`, payload: { reportObject: object } });
    });
    await this.audited(userId, 'REPORT_DELETED', artefactId);
  }

  async discard(userId: string, id: string): Promise<void> {
    const row = await this.owned(userId, id);
    if (row.status === 'READY') throw new ConflictException('This report is finished. Delete it from your reports instead.');
    await this.prisma.reportDraft.delete({ where: { id } });
    await this.audited(userId, 'REPORT_DRAFT_DISCARDED', id);
  }

  /** Drafts past their time lose their content (R6). */
  async expireDrafts(now = new Date()): Promise<number> {
    return (await this.prisma.reportDraft.updateMany({ where: { status: 'DRAFT', expiresAt: { lte: now } }, data: { status: 'EXPIRED', model: Prisma.DbNull } })).count;
  }
}
