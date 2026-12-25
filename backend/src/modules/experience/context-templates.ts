import type { Section } from './preference-registry.js';

/**
 * Default home templates per context (M14.2 D6; PAH-020, CND-GEN-001). A widget is a descriptor that points at a route that already
 * exists; no data is copied here and none is shown here. Contexts come only from the modules she switched on (and, for ordering, the
 * stage she confirmed), never from how she uses the app, so a template can never read as a diagnosis. Several contexts combine in her
 * module order; none hides another.
 */
export const TEMPLATE_VERSION = 'v1';

export interface Widget {
  key: string;
  title: string;
  section: Section;
  /** The existing route that holds the data, as in the OpenAPI document. */
  source: string;
}

const w = (key: string, title: string, section: Section, source: string): Widget => ({ key, title, section, source });

/** What every home has, whatever she has switched on. */
export const DEFAULT_WIDGETS: readonly Widget[] = [
  w('timeline', 'Your health timeline', 'timeline', '/health/timeline'),
  w('medications', 'Your medications', 'today', '/health/medications'),
  w('insights', 'What your records show', 'insights', '/health/findings'),
  w('ask-femme-ai', 'Ask FEMME AI', 'ai', '/ai/conversations'),
  w('notifications', 'Notices for you', 'today', '/notifications/unread-count'),
  // wellness is a section of every home, and it has its own widgets (M14.5 D12): each points at the route that already holds the records
  w('wellness-sleep', 'Your sleep', 'wellness', '/health/sleep'),
  w('wellness-nutrition', 'Your meals', 'wellness', '/health/food'),
  w('wellness-hydration', 'Your drinks', 'wellness', '/health/hydration'),
  w('wellness-check-ins', 'Your mood and energy', 'wellness', '/health/check-ins'),
  w('wellness-lifestyle', 'Your usual lifestyle', 'wellness', '/health/profile/me/lifestyle'),
];

/** Keyed by module key. */
export const MODULE_WIDGETS: Record<string, { title: string; widgets: readonly Widget[] }> = {
  'cycle-tracking': {
    title: 'Cycle tracking',
    widgets: [w('cycle-prediction', 'Next period and fertile window', 'cycle', '/health/cycle-predictions'), w('cycle-summary', 'Your cycles', 'cycle', '/health/cycles/summary'), w('cycle-trends', 'Cycle length over time', 'cycle', '/health/cycles/trends')],
  },
  fertility: {
    title: 'Trying to conceive',
    widgets: [w('fertility-calendar', 'Fertility calendar', 'cycle', '/health/fertility/calendar'), w('fertility-temperature', 'Basal temperature', 'cycle', '/health/fertility/temperature'), w('fertility-overview', 'Your fertility history', 'cycle', '/health/fertility')],
  },
  pcos: {
    title: 'PCOS',
    widgets: [w('pcos-summary', 'PCOS records', 'conditions', '/health/modules/pcos/summary'), w('pcos-cycle-patterns', 'Cycle patterns', 'cycle', '/health/cycles/patterns'), w('pcos-labs', 'Hormone and metabolic reports', 'labs', '/health/laboratory-results')],
  },
  migraine: {
    title: 'Migraine',
    widgets: [w('migraine-summary', 'Migraine records', 'conditions', '/health/modules/migraine/summary'), w('migraine-episodes', 'Recent episodes', 'conditions', '/health/modules/migraine/episodes'), w('migraine-findings', 'What your records show', 'insights', '/health/findings')],
  },
  thyroid: {
    title: 'Thyroid',
    widgets: [w('thyroid-summary', 'Thyroid records', 'conditions', '/health/modules/thyroid/summary'), w('thyroid-labs', 'TSH, T3 and T4 results', 'labs', '/health/laboratory-results/panels')],
  },
  endometriosis: { title: 'Endometriosis', widgets: [w('endometriosis-summary', 'Endometriosis records', 'conditions', '/health/modules/endometriosis/summary')] },
  adenomyosis: { title: 'Adenomyosis', widgets: [w('adenomyosis-summary', 'Adenomyosis records', 'conditions', '/health/modules/adenomyosis/summary')] },
  pmdd: { title: 'PMDD', widgets: [w('pmdd-summary', 'PMDD records', 'conditions', '/health/modules/pmdd/summary'), w('pmdd-days', 'Daily entries', 'conditions', '/health/modules/pmdd/days')] },
  menopause: { title: 'Perimenopause and menopause', widgets: [w('menopause-summary', 'Menopause records', 'conditions', '/health/modules/menopause/summary')] },
  'pregnancy-journey': {
    title: 'Pregnancy',
    widgets: [w('pregnancy-summary', 'Your pregnancy', 'pregnancy', '/health/pregnancy/{pregnancyId}/summary'), w('pregnancy-milestones', 'Milestones', 'pregnancy', '/health/pregnancy/{pregnancyId}/milestones')],
  },
  documents: { title: 'Documents', widgets: [w('lab-results', 'Laboratory results', 'labs', '/health/laboratory-results'), w('document-list', 'Your documents', 'documents', '/health/documents')] },
};

export interface ComposedTemplate {
  version: string;
  contexts: Array<{ key: string; title: string }>;
  widgets: Widget[];
}

/** The widgets for the modules she has on, in her module order, then what every home has, with no widget twice. */
export function composeTemplate(enabledModules: readonly string[]): ComposedTemplate {
  const contexts = enabledModules.filter((key) => MODULE_WIDGETS[key]).map((key) => ({ key, title: MODULE_WIDGETS[key].title }));
  const seen = new Set<string>();
  const widgets = [...contexts.flatMap((context) => MODULE_WIDGETS[context.key].widgets), ...DEFAULT_WIDGETS].filter((widget) => (seen.has(widget.key) ? false : (seen.add(widget.key), true)));
  return { version: TEMPLATE_VERSION, contexts, widgets };
}
