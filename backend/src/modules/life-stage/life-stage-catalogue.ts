import { LifeStage, LifeStageSupportKind } from '../../generated/prisma/client.js';

/**
 * What each life stage makes available (M12.1, D5). It describes availability only: choosing a stage never activates a
 * module, journey, consent, share or notification, and never touches a record. Anything she switches on, she switches on
 * herself through the existing routes. A woman with no confirmed stage is UNSET, which is not a stage and has no entry here.
 */
export const LIFE_STAGE_CATALOGUE_VERSION = 'v1';

/** The stage a woman reads as before she has confirmed one. Never stored, never a default of any other stage. */
export const UNSET = 'UNSET' as const;
export type CurrentStage = LifeStage | typeof UNSET;

export interface StageAvailability {
  key: LifeStage;
  title: string;
  /** How the timeline names it after "Stage changed to": neutral, no outcome, no reason. */
  milestoneLabel: string;
  /** The kinds of record she may point to as support for this stage; none is required and none is checked for what it says. */
  supportKinds: readonly LifeStageSupportKind[];
  /** Module and journey keys that exist in the onboarding catalogues and may be offered. Offered, never switched on. */
  modules: readonly string[];
  journeys: readonly string[];
  /** Notification kinds that belong to this stage. None exists yet: stage C tags them. */
  notificationKinds: readonly string[];
}

const { TRYING_PERIOD, PREGNANCY, PERIODS_STOPPED_STATEMENT } = LifeStageSupportKind;

export const LIFE_STAGE_CATALOGUE: Readonly<Record<LifeStage, StageAvailability>> = {
  TRACKING: { key: 'TRACKING', title: 'Tracking my cycle', milestoneLabel: 'tracking my cycle', supportKinds: [], modules: ['cycle-tracking'], journeys: [], notificationKinds: [] },
  CONCEIVING: { key: 'CONCEIVING', title: 'Planning or trying for a pregnancy', milestoneLabel: 'planning or trying for a pregnancy', supportKinds: [TRYING_PERIOD], modules: ['fertility'], journeys: ['fertility'], notificationKinds: [] },
  PREGNANT: { key: 'PREGNANT', title: 'Pregnant', milestoneLabel: 'pregnant', supportKinds: [PREGNANCY], modules: ['pregnancy-journey'], journeys: ['pregnancy'], notificationKinds: [] },
  PREGNANCY_ENDED: { key: 'PREGNANCY_ENDED', title: 'My pregnancy has ended', milestoneLabel: 'pregnancy ended', supportKinds: [PREGNANCY], modules: [], journeys: [], notificationKinds: [] },
  POSTPARTUM: { key: 'POSTPARTUM', title: 'After the birth', milestoneLabel: 'after the birth', supportKinds: [PREGNANCY], modules: [], journeys: [], notificationKinds: [] },
  MOTHERHOOD: { key: 'MOTHERHOOD', title: 'Motherhood', milestoneLabel: 'motherhood', supportKinds: [], modules: [], journeys: [], notificationKinds: [] },
  PERIMENOPAUSE: { key: 'PERIMENOPAUSE', title: 'Perimenopause', milestoneLabel: 'perimenopause', supportKinds: [PERIODS_STOPPED_STATEMENT], modules: ['menopause'], journeys: ['menopause'], notificationKinds: [] },
  MENOPAUSE: { key: 'MENOPAUSE', title: 'Menopause', milestoneLabel: 'menopause', supportKinds: [PERIODS_STOPPED_STATEMENT], modules: ['menopause'], journeys: ['menopause'], notificationKinds: [] },
};

export const LIFE_STAGES = Object.keys(LIFE_STAGE_CATALOGUE) as readonly LifeStage[];
export const SUPPORT_KINDS = Object.values(LifeStageSupportKind) as readonly LifeStageSupportKind[];

export const isLifeStage = (value: unknown): value is LifeStage => typeof value === 'string' && Object.hasOwn(LIFE_STAGE_CATALOGUE, value);
