import { BadRequestException, HttpStatus } from '@nestjs/common';

/**
 * Guards for how a consumer names a rule (M3.3 corrective stage, acceptance review F1 and F3).
 *
 * A rule is pinned as `key@version` so a historical finding can find the rule it
 * was computed with (GOV-033). The registry must therefore never answer for a
 * different version than the one asked for: before this guard an undefined or
 * fractional version was silently ignored or truncated by the query layer, and
 * a missing version returned an arbitrary one. Every malformed reference is
 * refused here, before any query.
 */
export const RULE_KEY_PATTERN = /^[a-z][a-z0-9-]{0,95}$/;
/** The largest value of the database's integer column. */
export const MAX_RULE_VERSION = 2_147_483_647;
/** The width of `RuleUsage.consumerRef`. */
export const MAX_CONSUMER_REF = 200;
export const CONSUMER_TYPES = ['MODULE_DECLARATION', 'CONTENT_VERSION', 'FINDING'] as const;
export type ConsumerType = (typeof CONSUMER_TYPES)[number];

const refuse = (message: string) =>
  new BadRequestException({ statusCode: HttpStatus.BAD_REQUEST, error: 'RULE_REFERENCE_INVALID', message });

export function assertRuleKey(key: unknown): string {
  if (typeof key !== 'string' || !RULE_KEY_PATTERN.test(key)) {
    throw refuse('A rule key is lowercase letters, digits and dashes, starting with a letter.');
  }
  return key;
}

export function assertRuleVersion(version: unknown): number {
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > MAX_RULE_VERSION) {
    throw refuse('A rule version is a whole number from 1.');
  }
  return version;
}

export function assertConsumerType(type: unknown): ConsumerType {
  if (typeof type !== 'string' || !(CONSUMER_TYPES as readonly string[]).includes(type)) {
    throw refuse('Unknown consumer type.');
  }
  return type as ConsumerType;
}

export function assertConsumerRef(ref: unknown): string {
  if (typeof ref !== 'string' || ref.trim() === '' || ref.length > MAX_CONSUMER_REF || ref.includes('\u0000')) {
    throw refuse(`A consumer reference is 1 to ${MAX_CONSUMER_REF} characters and not blank.`);
  }
  return ref;
}
