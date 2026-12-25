import { Injectable } from '@nestjs/common';

import type { DocumentObservationStatus, DocumentType } from '../../generated/prisma/client.js';
import { AiDocumentReader, MAX_VALUES } from '../ai-documents/ai-document-reader.service.js';
import { dataText, type AiFact } from './ai-facts.js';
import type { AiContextContributor, ContributorInput, ContributorResult } from './ai-contributor.js';

export const MAX_COMPARISONS = 5;

const TYPE_NAME: Record<DocumentType, string> = {
  LAB_REPORT: 'laboratory report',
  SCAN_REPORT: 'scan report',
  PRESCRIPTION: 'prescription',
  DISCHARGE_SUMMARY: 'discharge summary',
  MEDICAL_HISTORY: 'medical history',
  MEDICAL_CERTIFICATE: 'medical certificate',
  OTHER: 'document',
};

const verificationOf = (status: DocumentObservationStatus): 'UNVERIFIED' | 'USER_CONFIRMED' | 'CLINICIAN_CONFIRMED' =>
  status === 'PENDING_REVIEW' ? 'UNVERIFIED' : status.startsWith('CLINICIAN') ? 'CLINICIAN_CONFIRMED' : 'USER_CONFIRMED';

/**
 * The values read from her uploaded reports (M13.4 D15, D19 to D22; AI-039), for the kind she must turn on separately. The reading itself
 * (structured values only, strict shapes) is {@link AiDocumentReader}'s. A value is labelled as read from a document, and as not
 * confirmed until she confirms it. A draft is shown beside the latest confirmed result of the same test **only when the unit is exactly
 * the same**, as its own fact, never combined with it.
 */
@Injectable()
export class DocumentObservationsContributor implements AiContextContributor {
  readonly id = 'document-observations';
  readonly origin = 'DOCUMENT' as const;
  readonly categories = ['DOCUMENT_EXTRACTS'] as const;

  constructor(private readonly reader: AiDocumentReader) {}

  async contribute(input: ContributorInput): Promise<ContributorResult> {
    const { documents, dropped } = await this.reader.read(input.userId, input.question);
    const facts: Array<Omit<AiFact, 'token'>> = [];
    const drafts: Array<{ name: string; value: string; unit: string | null; numeric: number | null; observationId: string; when: string | null }> = [];
    for (const document of documents) {
      for (const { observationId, page, reviewStatus, value } of document.values) {
        if (facts.length >= MAX_VALUES) break;
        const verification = verificationOf(reviewStatus);
        facts.push({
          category: 'DOCUMENT_EXTRACTS',
          origin: 'DOCUMENT',
          rank: 1,
          domain: 'document-observations',
          kind: 'EXTRACTED_VALUE',
          text: `Value read from a ${TYPE_NAME[document.type]}${document.when ? ` dated ${document.when}` : ''}, page ${page}: '${dataText(value.name)}' ${value.value}${value.unit ? ` ${dataText(value.unit)}` : ''}${value.range ? ` (printed range ${value.range})` : ''}${value.flag ? `; the report marked it ${value.flag}` : ''}`,
          when: document.when,
          ref: { table: 'DocumentObservation', id: observationId, revision: null },
          subject: dataText(value.name),
          provenance: { source: 'DOCUMENT_EXTRACTED', verification, inputChannel: 'DOCUMENT' },
          flags: [],
        });
        if (verification === 'UNVERIFIED') drafts.push({ name: value.name, value: value.value, unit: value.unit, numeric: value.numeric, observationId, when: document.when });
      }
    }

    // a draft beside the latest confirmed result of the same test, only when the unit is exactly the same (D22)
    const confirmed = (input.wide?.observations ?? []).filter((observation) => observation.domain === 'laboratory-results' && observation.quantity?.original.unit);
    for (const draft of drafts) {
      if (facts.filter((fact) => fact.domain === 'document-comparison').length >= MAX_COMPARISONS) break;
      if (!draft.unit || draft.numeric === null) continue;
      const match = confirmed
        .filter((observation) => observation.label.toLowerCase() === draft.name.toLowerCase() && observation.quantity!.original.unit === draft.unit)
        .sort((a, b) => (b.time?.day ?? b.time?.month ?? '').localeCompare(a.time?.day ?? a.time?.month ?? ''))[0];
      if (!match) continue;
      facts.push({
        category: 'DOCUMENT_EXTRACTS',
        origin: 'DOCUMENT',
        rank: 1,
        domain: 'document-comparison',
        kind: 'DRAFT_BESIDE_CONFIRMED',
        text: `Comparison for '${dataText(draft.name)}': ${draft.value} ${dataText(draft.unit)} read from a report${draft.when ? ` dated ${draft.when}` : ''}, not confirmed; latest confirmed result ${dataText(match.quantity!.original.value)} ${dataText(draft.unit)}${match.time?.day ? ` on ${match.time.day}` : ''}. Shown side by side and never combined`,
        when: draft.when,
        ref: { table: 'DocumentObservation', id: draft.observationId, revision: null },
        subject: dataText(draft.name),
        provenance: { source: 'DOCUMENT_EXTRACTED', verification: 'UNVERIFIED', inputChannel: 'DOCUMENT' },
        flags: [],
      });
    }
    return { facts, limits: dropped > 0 ? [`${dropped} ${dropped === 1 ? 'value' : 'values'} read from your reports could not be read safely and ${dropped === 1 ? 'is' : 'are'} left out.`] : [] };
  }
}
