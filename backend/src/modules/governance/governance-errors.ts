import { BadRequestException, ConflictException, HttpStatus } from '@nestjs/common';

import { Prisma } from '../../generated/prisma/client.js';

/**
 * Maps the database's refusals (M3.1 migration) to stable, content-free codes.
 * The database remains the authority; the API only names what it refused.
 * Nothing here echoes a body, title or any submitted text.
 */
const TRIGGER_RULES: Array<[RegExp, string]> = [
  // Rule registry (M3.3). These come first: some content patterns below are generic enough to match them.
  [/rule version starts as DRAFT/, 'RULE_VERSION_MUST_START_AS_DRAFT'],
  [/retired rule version cannot change/, 'RULE_VERSION_RETIRED'],
  [/reviewed definition of a rule version cannot change after DRAFT/, 'RULE_VERSION_NOT_DRAFT'],
  [/approved rule version needs a cited, active, assessed evidence source/, 'RULE_VERSION_NEEDS_EVIDENCE'],
  [/Only a DRAFT rule version can be deleted/, 'RULE_VERSION_NOT_DRAFT'],
  [/Citations can change only while the rule version is a DRAFT/, 'RULE_VERSION_NOT_DRAFT'],
  [/rule version status change is not allowed/, 'RULE_VERSION_INVALID_TRANSITION'],
  [/rule definition cannot change once a version is past DRAFT/, 'RULE_DEFINITION_FROZEN'],
  [/Only an approved or retired rule version can be used/, 'RULE_VERSION_NOT_USABLE'],
  [/Rule usage records are append-only/, 'RULE_USAGE_APPEND_ONLY'],
  [/starts as DRAFT/, 'CONTENT_VERSION_MUST_START_AS_DRAFT'],
  [/retired content version cannot change/, 'CONTENT_VERSION_RETIRED'],
  [/reviewed text .* cannot change after DRAFT/, 'CONTENT_VERSION_NOT_DRAFT'],
  [/needs a cited, active, assessed evidence source/, 'CONTENT_VERSION_NEEDS_EVIDENCE'],
  [/clinical conclusion is not published/, 'CONTENT_CLINICAL_CONCLUSION_NOT_PUBLISHABLE'],
  [/Only a DRAFT content version can be deleted/, 'CONTENT_VERSION_NOT_DRAFT'],
  [/Citations can change only while the version is a DRAFT/, 'CONTENT_VERSION_NOT_DRAFT'],
  [/Only an ACTIVE evidence source can be cited/, 'EVIDENCE_SOURCE_NOT_ACTIVE'],
  [/content version status change is not allowed/, 'CONTENT_VERSION_INVALID_TRANSITION'],
  [/content item cannot change once a version is past DRAFT/, 'CONTENT_ITEM_FROZEN'],
  [/review record needs an active clinical reviewer/, 'CONTENT_REVIEW_ROLE_REQUIRED'],
  [/review decision needs a version in review/, 'CONTENT_VERSION_INVALID_TRANSITION'],
  [/author cannot decide the review/, 'CONTENT_REVIEWER_IS_AUTHOR'],
  [/need an approving review record|approving review record is written only with the approval/, 'CONTENT_REVIEW_RECORD_REQUIRED'],
  [/approval of a version cannot be rewritten/, 'CONTENT_APPROVAL_FROZEN'],
  [/Publication needs an active clinical reviewer/, 'CONTENT_REVIEW_ROLE_REQUIRED'],
  [/citing a retired source cannot be published/, 'CONTENT_SOURCE_RETIRED'],
  [/publisher of a version cannot be rewritten/, 'CONTENT_APPROVAL_FROZEN'],
  [/older than one already published/, 'CONTENT_VERSION_SUPERSEDED'],
  [/citing a retired rule cannot be published/, 'CONTENT_RULE_RETIRED'],
];

/** A refusal raised as the change is committed (a deferred rule) arrives as the adapter's own error, with the message. */
const isCommitRefusal = (error: unknown) => (error as { name?: string })?.name === 'DriverAdapterError';

function causeOf(error: unknown) {
  const meta = (error as { meta?: { driverAdapterError?: { cause?: { originalCode?: string; originalMessage?: string } } } })?.meta;
  const cause = meta?.driverAdapterError?.cause;
  return {
    code: cause?.originalCode ?? (error as { code?: string })?.code,
    message: cause?.originalMessage ?? (error as { message?: string })?.message ?? '',
  };
}

const envelope = (statusCode: number, error: string, message: string) => ({ statusCode, error, message });

export function mapGovernanceDatabaseError(error: unknown): never {
  const { code, message } = causeOf(error);
  if (code === 'P2002' || code === '23505') {
    throw new ConflictException(envelope(HttpStatus.CONFLICT, 'GOVERNANCE_ALREADY_EXISTS', 'This already exists.'));
  }
  if (code === '23503' || code === 'P2003') {
    throw new BadRequestException(envelope(HttpStatus.BAD_REQUEST, 'GOVERNANCE_REFERENCE_INVALID', 'A referenced record does not exist.'));
  }
  if (code === '23514') {
    const constraint = /violates check constraint "([^"]+)"/.exec(message)?.[1];
    throw new BadRequestException(
      envelope(HttpStatus.BAD_REQUEST, 'GOVERNANCE_RULE_VIOLATION', constraint ? `The values break the rule ${constraint}.` : 'The values break a rule.'),
    );
  }
  for (const [pattern, name] of TRIGGER_RULES) {
    if (pattern.test(message)) {
      throw new ConflictException(envelope(HttpStatus.CONFLICT, name, 'This change is not allowed in the current state.'));
    }
  }
  throw error;
}

export async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError || error instanceof Prisma.PrismaClientUnknownRequestError || isCommitRefusal(error)) {
      mapGovernanceDatabaseError(error);
    }
    throw error;
  }
}
