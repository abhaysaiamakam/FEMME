/**
 * Preference registry v1 (M14.1, frozen plan D1). The keys that personalisation owns, what each may hold and its default.
 * Her language, units, time zone, interaction mode, notification choices, goals, journeys, modules and life stage stay where they
 * live and are only read (D9). Nothing here is a health record, and nothing here says anything about her health.
 */
export const PREFERENCE_REGISTRY_VERSION = 'v1';

/** The parts of the home screen. A section she leaves out of her layout is moved to "more", never hidden or removed. */
export const SECTIONS = ['today', 'cycle', 'conditions', 'pregnancy', 'labs', 'documents', 'timeline', 'insights', 'ai', 'wellness'] as const;
export type Section = (typeof SECTIONS)[number];

export const QUICK_ACTIONS = ['log-symptom', 'log-period', 'log-mood', 'log-medication', 'log-sleep', 'log-pain', 'log-food', 'log-water', 'log-measurement', 'ask-ai', 'speak-to-ai', 'upload-document', 'add-lab'] as const;
export type QuickAction = (typeof QUICK_ACTIONS)[number];

/** The route each quick action opens, as in the OpenAPI document (M14.5 D12): a test holds that every one exists, so none is a placeholder. */
export const QUICK_ACTION_ROUTES: Readonly<Record<QuickAction, { method: 'post' | 'get'; path: string }>> = {
  'log-symptom': { method: 'post', path: '/health/symptoms/quick' },
  'log-period': { method: 'post', path: '/health/cycles' },
  'log-mood': { method: 'post', path: '/health/check-ins/quick' },
  'log-medication': { method: 'get', path: '/health/medications' },
  'log-sleep': { method: 'post', path: '/health/sleep/quick' },
  'log-pain': { method: 'post', path: '/health/symptoms/quick' },
  'log-food': { method: 'post', path: '/health/food/quick' },
  'log-water': { method: 'post', path: '/health/hydration/quick' },
  'log-measurement': { method: 'post', path: '/health/measurements' },
  'ask-ai': { method: 'post', path: '/ai/conversations' },
  'speak-to-ai': { method: 'post', path: '/ai/voice/transcriptions' },
  'upload-document': { method: 'post', path: '/health/documents' },
  // laboratory values come only from a document she uploads and reviews, so adding one starts with uploading it
  'add-lab': { method: 'post', path: '/health/documents' },
};

export const INPUT_METHODS = ['MANUAL', 'QUICK', 'VOICE', 'CHAT', 'DOCUMENT'] as const;
export type InputMethod = (typeof INPUT_METHODS)[number];

export const ADAPTATION_MODES = ['SUGGEST', 'AUTO'] as const;
export const DENSITIES = ['COMPACT', 'DETAILED'] as const;
export const EMPHASIS_TOPICS = ['cycle', 'conditions', 'pregnancy', 'labs', 'wellness'] as const;

export const REMINDER_KINDS = ['medication', 'cycle', 'check-in', 'lab', 'pregnancy'] as const;
export const DASHBOARD_ACTIONS = ['layout', 'quick-actions'] as const;

export type EngagementKindName = 'FEATURE_OPENED' | 'QUICK_ACTION_USED' | 'INPUT_METHOD_USED' | 'REMINDER_ACTED' | 'DASHBOARD_REARRANGED';

/** The controlled list of what may be counted (D3). Anything else is refused: there is no free text to count. */
export const ENGAGEMENT_KEYS: Record<EngagementKindName, readonly string[]> = {
  FEATURE_OPENED: SECTIONS,
  QUICK_ACTION_USED: QUICK_ACTIONS,
  INPUT_METHOD_USED: INPUT_METHODS,
  REMINDER_ACTED: REMINDER_KINDS,
  DASHBOARD_REARRANGED: DASHBOARD_ACTIONS,
};

export const MAX_EVENTS_PER_REQUEST = 20;

export interface PreferenceDefinition {
  key: string;
  title: string;
  kind: 'LIST' | 'ENUM';
  allowed: readonly string[];
  /** For a list: the most it may hold (and at least one). */
  max?: number;
  /** The use count this may be suggested from, when any. */
  inferFrom: EngagementKindName | null;
  /** For a single choice that is not itself the counted key: which counted keys vote for which value (a key not listed does not vote). */
  votes?: Record<string, string>;
  /** For a suggested list: the most it holds. */
  listSize?: number;
  /** What applies when nothing is stored. `null` means the experience derives it from her own choices (modules, journeys). */
  defaultValue: string | string[] | null;
}

export const PREFERENCES: Record<string, PreferenceDefinition> = {
  'dashboard.layout': { key: 'dashboard.layout', title: 'Order of your home screen', kind: 'LIST', allowed: SECTIONS, max: SECTIONS.length, inferFrom: 'FEATURE_OPENED', listSize: 6, defaultValue: null },
  quickActions: { key: 'quickActions', title: 'Your quick actions', kind: 'LIST', allowed: QUICK_ACTIONS, max: 6, inferFrom: 'QUICK_ACTION_USED', listSize: 4, defaultValue: null },
  'input.preferred': { key: 'input.preferred', title: 'How you like to add things', kind: 'ENUM', allowed: INPUT_METHODS, inferFrom: 'INPUT_METHOD_USED', defaultValue: null },
  'content.emphasis': { key: 'content.emphasis', title: 'What you want to see more of', kind: 'LIST', allowed: EMPHASIS_TOPICS, max: 4, inferFrom: null, defaultValue: [] },
  'features.prominent': { key: 'features.prominent', title: 'Features kept close', kind: 'LIST', allowed: SECTIONS, max: 5, inferFrom: 'FEATURE_OPENED', listSize: 3, defaultValue: [] },
  'adaptation.mode': { key: 'adaptation.mode', title: 'Whether FEMME may adapt by itself', kind: 'ENUM', allowed: ADAPTATION_MODES, inferFrom: null, defaultValue: 'SUGGEST' },
  'view.density': { key: 'view.density', title: 'Short summaries or detailed views', kind: 'ENUM', allowed: DENSITIES, inferFrom: 'FEATURE_OPENED', votes: { today: 'COMPACT', insights: 'DETAILED', labs: 'DETAILED', timeline: 'DETAILED' }, defaultValue: 'COMPACT' },
  'entry.simplified': { key: 'entry.simplified', title: 'Simplified entry for quick logging', kind: 'ENUM', allowed: ['ON', 'OFF'], inferFrom: 'INPUT_METHOD_USED', votes: { QUICK: 'ON', MANUAL: 'OFF' }, defaultValue: 'OFF' },
};

/**
 * The twelve kinds the proactive engine may raise (M14.4): the same list as `KIND_KEYS` in the proactive module, written out here so that
 * the experience registry does not import the engine; a conformance test holds the two equal.
 */
export const PROACTIVE_KIND_KEYS = ['NOTICE_CHANGE', 'REVIEW_PATTERN', 'FOLLOW_UP_EPISODE', 'INCOMPLETE_RECORD', 'MILESTONE_EDUCATION', 'PERIODIC_SUMMARY', 'UPCOMING_EXPECTED', 'DOCUMENT_REVIEW_PENDING', 'MEDICATION_LIST_CHECK', 'GOAL_PROGRESS', 'APPOINTMENT_PREP', 'ANALYSIS_READY', 'MORE_NEEDED', 'PATTERN_HEADS_UP', 'ROUTINE_CHANGE'] as const;

/** What she chooses about FEMME starting a conversation (M14.4 D5, D27, D30, D34): all off until she says, set only by her. */
Object.assign(PREFERENCES, {
  'proactive.master': { key: 'proactive.master', title: 'Whether FEMME may point things out by itself', kind: 'ENUM', allowed: ['ON', 'OFF'], inferFrom: null, defaultValue: 'OFF' },
  'proactive.kinds': { key: 'proactive.kinds', title: 'What FEMME may point out', kind: 'LIST', allowed: PROACTIVE_KIND_KEYS, max: PROACTIVE_KIND_KEYS.length, inferFrom: null, defaultValue: [] },
  'proactive.notify': { key: 'proactive.notify', title: 'What may also reach you as a notification', kind: 'LIST', allowed: PROACTIVE_KIND_KEYS, max: PROACTIVE_KIND_KEYS.length, inferFrom: null, defaultValue: [] },
  'proactive.sensitiveNotify': { key: 'proactive.sensitiveNotify', title: 'Sensitive topics that may reach you as a notification', kind: 'LIST', allowed: PROACTIVE_KIND_KEYS, max: PROACTIVE_KIND_KEYS.length, inferFrom: null, defaultValue: [] },
  'proactive.digestEvery': { key: 'proactive.digestEvery', title: 'One notification for several, daily or weekly', kind: 'ENUM', allowed: ['EACH', 'DAILY', 'WEEKLY'], inferFrom: null, defaultValue: 'WEEKLY' },
  'proactive.discreet': { key: 'proactive.discreet', title: 'No notifications about this at all', kind: 'ENUM', allowed: ['ON', 'OFF'], inferFrom: null, defaultValue: 'OFF' },
  'summary.everyDays': { key: 'summary.everyDays', title: 'A regular summary of your records', kind: 'ENUM', allowed: ['OFF', '30', '60', '90'], inferFrom: null, defaultValue: 'OFF' },
  'proactive.window': { key: 'proactive.window', title: 'When in the day FEMME may point things out', kind: 'ENUM', allowed: ['MORNING', 'AFTERNOON', 'EVENING'], inferFrom: null, defaultValue: 'MORNING' },
} satisfies Record<string, PreferenceDefinition>);

export const PREFERENCE_KEYS = Object.keys(PREFERENCES);

export class PreferenceValueError extends Error {}

/** The value in the form it is stored, or an error that says what is wrong. Lists keep her order, with no repeats. */
export function normaliseValue(key: string, value: unknown): string | string[] {
  const definition = PREFERENCES[key];
  if (!definition) throw new PreferenceValueError('That is not a preference FEMME keeps.');
  if (definition.kind === 'ENUM') {
    if (typeof value !== 'string' || !definition.allowed.includes(value)) throw new PreferenceValueError(`Choose one of: ${definition.allowed.join(', ')}.`);
    return value;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) throw new PreferenceValueError('A list of choices is needed.');
  const unique = [...new Set(value as string[])];
  if (unique.length !== value.length) throw new PreferenceValueError('Each choice can appear once.');
  const unknown = unique.find((item) => !definition.allowed.includes(item));
  if (unknown !== undefined) throw new PreferenceValueError(`"${unknown.slice(0, 40)}" is not one of: ${definition.allowed.join(', ')}.`);
  const least = definition.defaultValue === null ? 1 : 0;
  if (unique.length < least || unique.length > (definition.max ?? unique.length)) throw new PreferenceValueError(`Choose between ${least} and ${definition.max} items.`);
  return unique;
}

export function isEngagementEvent(kind: string, key: string): boolean {
  const keys = ENGAGEMENT_KEYS[kind as EngagementKindName];
  return keys !== undefined && keys.includes(key);
}
