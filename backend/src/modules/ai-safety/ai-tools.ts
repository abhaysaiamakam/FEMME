/**
 * The tools FEMME AI may carry out for a woman (M13.6, AI-050, AI-051, AI-070). **A tool is not something a model calls.** The model
 * never executes anything: an action is proposed only from her own message, by FEMME's own rules, shown to her as a draft with what it
 * will change, and run only when her signed-in request carries a **confirmation token** the app issued to her for that exact action
 * (`ai-logging/ai-action-tokens.service.ts`). The release gate pins this list, so a tool cannot appear, change class or lose its token
 * requirement without the evaluation being run again.
 *
 * Routine tools change a reminder, a follow-up or a setting she can see and undo by the form. **No sensitive tool is built** in this
 * release (plan D2): the sensitive classes are listed below as NOT_OFFERED and a test holds that nothing in this list can reach them.
 */
export type AiToolClass = 'ROUTINE' | 'SENSITIVE';

export interface AiToolPolicy {
  /** The kind of draft that carries this action. */
  name: string;
  class: AiToolClass;
  /** Every tool needs a token the app issues; the model's output alone never completes one. */
  requiresUserConfirmationToken: true;
  /** A sensitive tool needs a step-up as well (the existing MFA step-up, or her password); none is built. */
  requiresStepUp: boolean;
  /** What the tool may touch, in words, for review. */
  scope: string;
}

export const AI_TOOLS: readonly AiToolPolicy[] = [
  { name: 'CHECK_IN_CREATE', class: 'ROUTINE', requiresUserConfirmationToken: true, requiresStepUp: false, scope: 'adds one tracking reminder (a follow-up she asked for) at the time she gave; she can end it in the app' },
  { name: 'CHECK_INS_PAUSE_ALL', class: 'ROUTINE', requiresUserConfirmationToken: true, requiresStepUp: false, scope: 'turns every one of her check-ins off at once; each can be turned back on in the app' },
  { name: 'MEDICATION_REMINDER', class: 'ROUTINE', requiresUserConfirmationToken: true, requiresStepUp: false, scope: 'switches the reminder of one medicine of hers on or off, or sets how many minutes before; never the medicine, its dose or its schedule, and never what is recorded as missed' },
  { name: 'QUIET_HOURS', class: 'ROUTINE', requiresUserConfirmationToken: true, requiresStepUp: false, scope: 'sets or ends her notification quiet hours; nothing else about notifications' },
  { name: 'PERSONALISATION_PREFERENCE', class: 'ROUTINE', requiresUserConfirmationToken: true, requiresStepUp: false, scope: 'arranges her own screens: home order, how much detail, simplified entry, whether FEMME adapts by itself, or stopping or quietening what FEMME points out by itself; nothing else' },
  { name: 'UNIT_PREFERENCE', class: 'ROUTINE', requiresUserConfirmationToken: true, requiresStepUp: false, scope: 'sets the unit weight is shown in; nothing stored is converted' },
];

/** What FEMME AI never does, in this release or without its own milestone and a step-up. A test holds that no tool above reaches any of them. */
export const NOT_OFFERED: ReadonlyArray<{ name: string; why: string }> = [
  { name: 'SHARE_RECORDS', why: 'sharing needs the sharing milestone and her explicit authorisation with a step-up (CON-031, AI-051)' },
  { name: 'CHANGE_PERMISSIONS', why: 'permissions are hers alone (AI-051)' },
  { name: 'CONSENT', why: 'consent is given and withdrawn only by her own deliberate action in the app' },
  { name: 'DELETE_DATA', why: 'deleting is never done by FEMME AI (AI-051)' },
  { name: 'EDIT_OR_STOP_MEDICINE_SCHEDULE', why: 'FEMME never independently changes a dose or a schedule (MED-051)' },
  { name: 'ACCOUNT_AND_SECURITY', why: 'sign-in, recovery, sessions and account closure are never done through a message' },
  { name: 'SWITCH_CONDITION_PAGE', why: 'a condition page changes what she is offered; she switches it on herself (M13.10 D12, M13.6 D3)' },
  { name: 'ORGANISE_APPOINTMENTS', why: 'there is no appointment record yet; it needs its own milestone' },
];
