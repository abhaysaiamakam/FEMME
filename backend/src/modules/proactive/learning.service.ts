import { Injectable } from '@nestjs/common';

import { PreferenceStoreService } from '../experience/preference-store.service.js';
import { ExperienceContextService } from '../experience/experience-context.service.js';
import { learn, WINDOW_NAMES, type LearningReason, type WindowName } from './learning-math.js';
import { ProactiveStore } from './proactive-store.js';

/**
 * The engine learns when she reads what it points out and moves her window there, within the M14.2 stability rule (M14.4 D28; PRO-060).
 * Only for a woman who chose automatic adaptation and consented, only a window she did not choose herself, at most one change of any kind in
 * 14 days, explained in her changelog and undoable like any other automatic change. It reads counts of opens, never a health value.
 */
@Injectable()
export class ProactiveLearningService {
  constructor(
    private readonly store: ProactiveStore,
    private readonly preferences: PreferenceStoreService,
    private readonly experience: ExperienceContextService,
  ) {}

  async learnFor(userId: string, now = new Date()): Promise<{ applied: WindowName | null; reason: LearningReason | 'APPLIED' }> {
    const facts = await this.preferences.autoFacts(userId, 'proactive.window');
    if (!facts.autoAllowed) return { applied: null, reason: 'NOT_AUTO' };
    const exp = await this.experience.read(userId);
    const chosen = exp.chosen['proactive.window'];
    const currentWindow = (typeof chosen === 'string' && (WINDOW_NAMES as string[]).includes(chosen) ? chosen : 'MORNING') as WindowName;
    const decision = learn({ stats: await this.store.kindStatRows(userId), currentWindow, windowIsExplicit: facts.explicit, autoAllowed: facts.autoAllowed, now, lastAutoChangeAt: facts.lastAutoChangeAt, lastHerNoAt: facts.lastHerNoAt });
    if (!decision.change) return { applied: null, reason: decision.reason };
    await this.preferences.applyAuto(userId, decision.change.key, decision.change.value, { days: decision.change.evidenceDays, share: decision.change.evidenceShare }, 'PROACTIVE_OPEN_HOURS_V1');
    return { applied: decision.change.value, reason: 'APPLIED' };
  }
}
