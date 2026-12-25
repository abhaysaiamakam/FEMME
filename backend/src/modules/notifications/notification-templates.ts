/**
 * The wording of every notification (M8.1; NOT-013/017, D3, D9, D11). Versioned: a record keeps the version it was
 * planned with. No health detail, no names, no reasons, nothing a person could not safely see on a locked screen.
 *
 * Wording approved by the owner at the stage B gate (2026-12-08), without a support line while there is no support address.
 * **Not legally or clinically reviewed.**
 */
export interface NotificationTemplate {
  title: string;
  /** `{when}` is replaced by the time of the event; `{name}` only where a template says so. Nothing else is filled in. */
  lines: readonly string[];
}

export const NOTIFICATION_TEMPLATES: Record<string, Record<number, NotificationTemplate>> = {
  'security.new-device': {
    1: {
      title: 'New sign-in to your FEMME account',
      lines: [
        'Your account was signed in to on {when} from a device we have not seen before.',
        'If this was you, there is nothing to do.',
        'If it was not you, reset your password now. That also signs out other devices.',
      ],
    },
  },
  // M8.2: wording approved by the owner at the stage B gate (2026-12-08). The subject is generic in both, because
  // subjects show on locked screens. Not legally or clinically reviewed.
  'reminder.medication': {
    1: {
      title: 'You have a FEMME reminder',
      lines: ['A reminder you set is for {when}.', 'Open FEMME to see it.', 'FEMME reminders can arrive late or not at all. Do not rely on them alone.'],
    },
  },
  /** Only when she opted in to detail (NOT-018), and in the app, where she is signed in. */
  'reminder.medication.detail': {
    1: {
      title: 'You have a FEMME reminder',
      lines: ['{name} is scheduled for {when}.', 'Open FEMME to record it as taken or skipped.', 'FEMME reminders can arrive late or not at all. Do not rely on them alone.'],
    },
  },
  // M8.3: wording for check-ins and tracking reminders. Generic everywhere: the subject shows on locked screens and
  // nothing says what the check-in is about. Not legally or clinically reviewed; shown to the owner at the stage B gate.
  'checkin.due': {
    1: {
      title: 'Your FEMME check-in is ready',
      lines: ['A check-in you set is ready ({when}).', 'Open FEMME to answer it, skip it or answer it later.', 'FEMME reminders can arrive late or not at all. Do not rely on them alone.'],
    },
  },
  'checkin.tracking': {
    1: {
      title: 'You have a FEMME reminder',
      lines: ['A reminder you set is for {when}.', 'Open FEMME to see it.', 'FEMME reminders can arrive late or not at all. Do not rely on them alone.'],
    },
  },
  // M8.3 stage D: the gentle message after a long time without records (PRO-005) and the follow-up she asked for after
  // reviewing a document (PRO-004). Generic; no health term; nothing about why. Not legally or clinically reviewed.
  'checkin.inactivity': {
    1: {
      title: 'Your FEMME reminders',
      lines: ['Would you like to keep, change or pause your FEMME reminders?', 'Open FEMME to choose. Nothing changes unless you change it.', 'You can turn these messages off in your check-in settings.'],
    },
  },
  'checkin.document-follow-up': {
    1: {
      title: 'You have a FEMME reminder',
      lines: ['You asked FEMME to remind you about a document ({when}).', 'Open FEMME to see it.'],
    },
  },
  // M14.4: a pointer only. The same words whatever the item is, because the subject shows on a locked screen (NOT-017). Not clinically reviewed.
  'proactive.observation': { 1: { title: 'You have a new observation in FEMME.', lines: ['Open FEMME to see it.', 'You can turn these off at any time.'] } },
  'proactive.digest': { 1: { title: 'You have new observations in FEMME.', lines: ['Open FEMME to see them.', 'You can turn these off at any time.'] } },
  'security.staff-access': {
    1: {
      title: 'FEMME staff accessed your records',
      lines: [
        'A member of FEMME staff used special access to your records on {when}.',
        'This access is limited in time and every use is logged.',
      ],
    },
  },
};

/** The text of one notification, or null when there is no such template. */
export function render(type: string, version: number, when: Date, timeZone: string, values: Record<string, string> = {}): { title: string; lines: string[] } | null {
  const template = NOTIFICATION_TEMPLATES[type]?.[version];
  if (!template) return null;
  const stamp = `${new Intl.DateTimeFormat('en-GB', { timeZone, dateStyle: 'long', timeStyle: 'short', hourCycle: 'h23' }).format(when)} (${timeZone})`;
  // One pass, so that nothing inside a filled-in value is read as a placeholder.
  const filled: Record<string, string> = { ...values, when: stamp };
  return { title: template.title, lines: template.lines.map((line) => line.replace(/\{(\w+)\}/g, (whole, key: string) => filled[key] ?? whole)) };
}
