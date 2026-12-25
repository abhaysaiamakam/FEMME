import type { CurrentStage } from './life-stage-catalogue.js';

/**
 * Support resources for a woman whose stage is "pregnancy ended" (M12.1, D7, LSX-004). An empty slot until a clinical reviewer
 * has approved content (DD-047): nothing is invented, nothing unreviewed is shown, and nothing is sent. An item appears only
 * with the name of its reviewer and the day it was approved; one without them is never shown. When a reviewer exists, content
 * arrives through the content workflow of M3.2 and is listed here by a reviewed change.
 */
export interface ApprovedSupportResource {
  title: string;
  body: string;
  reviewedBy: string;
  approvedOn: string;
}

export const APPROVED_SUPPORT_RESOURCES: readonly ApprovedSupportResource[] = [];

export interface SupportResources {
  status: 'NONE_APPROVED' | 'APPROVED';
  items: ReadonlyArray<Pick<ApprovedSupportResource, 'title' | 'body'>>;
}

/** The slot for her stage: only "pregnancy ended" has one. */
export function supportResourcesFor(stage: CurrentStage, approved: readonly ApprovedSupportResource[] = APPROVED_SUPPORT_RESOURCES): SupportResources | null {
  if (stage !== 'PREGNANCY_ENDED') return null;
  const items = approved.filter((item) => item.reviewedBy.trim() !== '' && /^\d{4}-\d{2}-\d{2}$/.test(item.approvedOn)).map(({ title, body }) => ({ title, body }));
  return items.length > 0 ? { status: 'APPROVED', items } : { status: 'NONE_APPROVED', items: [] };
}
