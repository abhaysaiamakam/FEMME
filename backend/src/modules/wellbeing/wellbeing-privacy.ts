import type { PermissionScope } from '../access-control/constants/permission-scopes.js';

/**
 * Who may see each M10.1 record (D5, D6), declared before the tables exist so that each migration and service is checked
 * against it. `scope: null` means it can never be shared with anyone.
 */
export interface WellbeingPrivacy {
  stage: 'B' | 'C' | 'D';
  scope: PermissionScope | null;
  /** May appear on a timeline shared with a clinician (never when it cannot be shared). */
  onSharedTimeline: boolean;
  /**
   * May be read by a findings analysis. Only sleep, activity and wellbeing check-ins may, and only under her own separate, default-off LIFESTYLE_INSIGHTS
   * choice, as controlled columns without notes (H1, ADR-117). Food, hydration, the lifestyle profile and the journal never may.
   */
  findingsInput: boolean;
  /**
   * Excluded from anything AI reads. Only the journal is (its own words stay private). The structured wellness records are read by FEMME AI
   * as counts and levels, under her separate default-off LIFESTYLE category consent (M14.5 D5, ADR-112); the notes and descriptions in them never enter.
   */
  aiExcluded: boolean;
}

const entry = (stage: WellbeingPrivacy['stage'], scope: PermissionScope | null, aiExcluded = false, findingsInput = false): WellbeingPrivacy => ({ stage, scope, onSharedTimeline: scope !== null, findingsInput, aiExcluded });

export const WELLBEING_PRIVACY = {
  SleepEntry: entry('B', 'LIFESTYLE', false, true),
  ActivityEntry: entry('B', 'LIFESTYLE', false, true),
  FoodEntry: entry('C', 'LIFESTYLE'),
  HydrationEntry: entry('C', 'LIFESTYLE'),
  WellbeingCheckIn: entry('D', 'WELLBEING', false, true),
  JournalEntry: entry('D', null, true),
} as const satisfies Record<string, WellbeingPrivacy>;
