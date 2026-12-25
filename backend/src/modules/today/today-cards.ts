/**
 * What goes on her Today view and in what order (owner decision, 2026-12-23). Pure: the order comes from her own experience layout, and what
 * must never be shown together with a life stage is decided here.
 */
export const CARD_KEYS = ['noticed', 'steps', 'coming-up', 'pregnancy', 'cycle', 'to-review'] as const;
export type CardKey = (typeof CARD_KEYS)[number];

export interface Card {
  key: CardKey;
  data: unknown;
}

/** Stages in which no period, fertile window or cycle day is put in front of her. */
const NO_CYCLE: ReadonlySet<string> = new Set(['PREGNANT', 'PREGNANCY_ENDED', 'POSTPARTUM', 'MENOPAUSE']);

export function showsCycle(stage: string, modules: readonly string[], pregnant: boolean): boolean {
  return !pregnant && !NO_CYCLE.has(stage) && modules.includes('cycle-tracking');
}

/** After a pregnancy ended nothing about a pregnancy is put in front of her, whatever a record still says. */
export function showsPregnancy(stage: string, pregnant: boolean): boolean {
  return pregnant && stage !== 'PREGNANCY_ENDED';
}

/** The section of her layout each card belongs to; a card with none is time-bound and comes first. */
const SECTION_OF: Readonly<Partial<Record<CardKey, string>>> = { pregnancy: 'pregnancy', cycle: 'cycle', 'to-review': 'documents' };

export function orderCards(cards: readonly Card[], sections: readonly string[]): Card[] {
  const rank = (card: Card) => {
    const section = SECTION_OF[card.key];
    if (!section) return CARD_KEYS.indexOf(card.key) - CARD_KEYS.length;
    const at = sections.indexOf(section);
    return at === -1 ? sections.length + CARD_KEYS.indexOf(card.key) : at;
  };
  return [...cards].sort((a, b) => rank(a) - rank(b));
}
