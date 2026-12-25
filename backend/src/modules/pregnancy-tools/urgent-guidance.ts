import type { ContentServingService } from '../governance/content-serving.service.js';

/**
 * What she is shown when she is worried about her baby's movements, or when her contractions reach an approved limit. The approved wording is
 * served when it exists; **when it does not, this plain fallback is shown instead, so the urgent path is never silent.** It never says that
 * anything is normal and never tells her to wait.
 */
export const MOVEMENTS_GUIDANCE_KEY = 'safety-reduced-movements';
export const CONTRACTIONS_GUIDANCE_KEY = 'safety-contractions-pattern';
export const FEEDING_GUIDANCE_KEY = 'safety-feeding-concern';

export const FALLBACK_GUIDANCE: Record<string, { title: string; body: string }> = {
  [MOVEMENTS_GUIDANCE_KEY]: {
    title: 'Worried about your baby’s movements',
    body: 'If you are worried about your baby’s movements, contact your midwife, doctor or maternity unit now. Do not wait until the next appointment and do not rely on this app.',
  },
  [FEEDING_GUIDANCE_KEY]: {
    title: 'Worried about feeding or about how you feel',
    body: 'If a breast is hard, red, hot or painful, you have a fever, your baby will not feed or seems unwell, or you are worried about anything, contact your midwife, doctor, health visitor or maternity unit now. Do not wait until the next appointment and do not rely on this app.',
  },
  [CONTRACTIONS_GUIDANCE_KEY]: {
    title: 'Your contractions',
    body: 'Contact your maternity unit now to tell them about your contractions. If you are worried at any time, or something does not feel right, contact them straight away.',
  },
};

export interface Guidance { key: string; title: string; body: string; source: 'APPROVED_CONTENT' | 'FALLBACK' }

export async function guidanceFor(content: ContentServingService, key: string): Promise<Guidance> {
  try {
    const item = (await content.get(key, 'en')) as { title?: string; body?: string };
    if (item.title && item.body) return { key, title: item.title, body: item.body, source: 'APPROVED_CONTENT' };
  } catch {
    // not published (or not servable): the fallback below is shown
  }
  return { key, ...FALLBACK_GUIDANCE[key], source: 'FALLBACK' };
}
