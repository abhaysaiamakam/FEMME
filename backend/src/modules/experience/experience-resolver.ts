import { composeTemplate } from './context-templates.js';
import { INPUT_METHODS, PREFERENCES, QUICK_ACTIONS, SECTIONS, type QuickAction, type Section } from './preference-registry.js';

/**
 * Her effective home (M14.1 D6, M14.2 D4 to D6; PAH-020 to PAH-023, PAH-033, INP-101 to INP-105, FND-038). A pure function over inputs that
 * are each read where they live: her enabled modules, her confirmed life stage, her saved preferences. It never hides, removes or
 * disables a record, module, condition, journey, goal, input method or entry form: a section she leaves out of her layout is listed under
 * `more`, an input method she uses less stays in the list, and full forms and detailed views are always reachable. A stage only reorders
 * the *default* among sections her own modules already give her; `UNSET` is a normal state.
 */
export interface ResolverInput {
  enabledModules: readonly string[];
  stage: string;
  saved: Partial<Record<string, string | string[]>>;
  journeyCount: number;
  /** How each saved value came to be, for the labels (set by her, accepted, applied automatically). */
  provenance?: Partial<Record<string, { label: 'SET_BY_YOU' | 'ACCEPTED_SUGGESTION' | 'APPLIED_AUTOMATICALLY'; confidence: 'LOW' | 'MEDIUM' | 'HIGH' | null }>>;
}

const MODULE_SECTION: Record<string, Section> = {
  'cycle-tracking': 'cycle',
  fertility: 'cycle',
  documents: 'documents',
  'health-records': 'timeline',
  'pregnancy-journey': 'pregnancy',
  pcos: 'conditions',
  migraine: 'conditions',
  thyroid: 'conditions',
  endometriosis: 'conditions',
  adenomyosis: 'conditions',
  pmdd: 'conditions',
  menopause: 'conditions',
};

/** The timeline groups each home section stands for, so her timeline can open on what her home puts first (M14.5 D12). */
const SECTION_TIMELINE_GROUPS: Partial<Record<Section, readonly string[]>> = {
  cycle: ['reproductive'],
  conditions: ['conditions', 'symptoms', 'events'],
  pregnancy: ['reproductive', 'milestones'],
  labs: ['laboratory'],
  documents: ['documents'],
  wellness: ['lifestyle'],
};

const STAGE_FIRST: Record<string, Section> = { PREGNANT: 'pregnancy', PREGNANCY_ENDED: 'pregnancy', POSTPARTUM: 'pregnancy', CONCEIVING: 'cycle', TRACKING: 'cycle' };

/**
 * Safety components that are always present and cannot be removed, reordered away or hidden by any layout, preference, adaptation or
 * prediction (PAH-033, FND-038). Nothing an adaptation can name refers to them.
 */
export const PINNED = [
  { key: 'urgent-help', removable: false },
  { key: 'emergency-guidance', removable: false },
  { key: 'safety-notices', removable: false },
  { key: 'care-contacts', removable: false },
] as const;

export function resolveExperience(input: ResolverInput) {
  const modules = new Set(input.enabledModules);
  const fromModules = [...new Set(input.enabledModules.map((module) => MODULE_SECTION[module]).filter((section): section is Section => Boolean(section)))];

  const stageFirst = STAGE_FIRST[input.stage];
  const defaultLayout = unique<Section>(['today', ...(stageFirst && fromModules.includes(stageFirst) ? [stageFirst] : []), ...fromModules, 'timeline', 'insights', 'ai', 'wellness']);
  const savedLayout = input.saved['dashboard.layout'] as Section[] | undefined;
  const layout = savedLayout ?? defaultLayout;

  const defaultQuick: QuickAction[] = unique<QuickAction>([
    'log-symptom',
    ...(modules.has('cycle-tracking') ? (['log-period'] as const) : []),
    'ask-ai',
    ...(modules.has('documents') ? (['upload-document'] as const) : []),
  ]);
  const savedQuick = input.saved.quickActions as QuickAction[] | undefined;
  const preferredInput = (input.saved['input.preferred'] as string | undefined) ?? null;
  // A voice preference puts the way to speak first, unless she chose her quick actions herself.
  const quick = savedQuick ?? unique<QuickAction>([...(preferredInput === 'VOICE' ? (['speak-to-ai'] as const) : []), ...defaultQuick]);

  const empty = input.journeyCount === 0 && input.enabledModules.length === 0 && Object.keys(input.saved).length === 0 && input.stage === 'UNSET';
  const template = composeTemplate(input.enabledModules);
  const widgetsBySection = (section: Section) => template.widgets.filter((widget) => widget.section === section);

  // the other surfaces read the same context: what comes first changes, what is available never does (M14.5 D12, D19)
  const emphasis = (input.saved['content.emphasis'] as string[] | undefined) ?? (PREFERENCES['content.emphasis'].defaultValue as string[]);
  const firstSections = [...emphasis.filter((topic): topic is Section => (SECTIONS as readonly string[]).includes(topic)), ...layout].filter((section, index, all) => all.indexOf(section) === index);
  const timelineFirst = unique(firstSections.flatMap((section) => SECTION_TIMELINE_GROUPS[section] ?? [])).slice(0, 6);

  return {
    coldStart: empty,
    layout: {
      sections: layout,
      more: SECTIONS.filter((section) => !layout.includes(section)),
      origin: savedLayout ? 'SAVED' : 'DEFAULT',
      /** The widgets under each section she sees, and under "more": every widget of her template appears exactly once. */
      widgets: Object.fromEntries(SECTIONS.map((section) => [section, widgetsBySection(section)])),
    },
    template: { version: template.version, contexts: template.contexts },
    quickActions: { items: quick, more: QUICK_ACTIONS.filter((action) => !quick.includes(action)), origin: savedQuick ? 'SAVED' : 'DEFAULT' },
    /** Every input method is always listed; the one she prefers comes first. Nothing is ever removed (INP-105). */
    inputMethods: { order: preferredInput && INPUT_METHODS.includes(preferredInput as never) ? [preferredInput, ...INPUT_METHODS.filter((method) => method !== preferredInput)] : [...INPUT_METHODS], all: [...INPUT_METHODS] },
    entry: { simplified: (input.saved['entry.simplified'] ?? PREFERENCES['entry.simplified'].defaultValue) === 'ON', fullFormsAvailable: true },
    view: { density: (input.saved['view.density'] as string | undefined) ?? (PREFERENCES['view.density'].defaultValue as string), detailedViewsAvailable: true },
    adaptation: { mode: (input.saved['adaptation.mode'] as string | undefined) ?? (PREFERENCES['adaptation.mode'].defaultValue as string) },
    /** How the other surfaces take her experience. Each lists what comes first; none removes anything, so every group and topic stays available. */
    surfaces: {
      timeline: { groupsFirst: timelineFirst, everyGroupAvailable: true },
      education: { topicsFirst: emphasis, everyTopicAvailable: true },
      voice: { spokenFirst: preferredInput === 'VOICE' },
      reports: { sectionsFirst: layout.filter((section) => SECTION_TIMELINE_GROUPS[section] !== undefined), status: 'READY_FOR_M9_3' as const, everySectionAvailable: true },
      wellness: { widgets: widgetsBySection('wellness').map((widget) => widget.key) },
    },
    pinned: PINNED,
    preferredInput,
    contentEmphasis: (input.saved['content.emphasis'] as string[] | undefined) ?? (PREFERENCES['content.emphasis'].defaultValue as string[]),
    prominentFeatures: (input.saved['features.prominent'] as string[] | undefined) ?? (PREFERENCES['features.prominent'].defaultValue as string[]),
    labels: input.provenance ?? {},
  };
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}
