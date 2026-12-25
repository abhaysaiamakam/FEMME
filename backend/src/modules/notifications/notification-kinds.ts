/**
 * Proactive notifications (M8.3 stage D, IDN-093, PRO-001): messages FEMME starts on her behalf, as opposed to security
 * notices and the time-critical reminders she set for medicines. Every one must go through ordinary notification
 * planning, so that quiet hours, her daily limit, her pause and snooze, and her channel choices always apply. A
 * proactive type may never be a security notice and may never use the time-critical path; planning refuses both, and
 * a conformance test fails for a notification type that is not classified here or a proactive one used any other way.
 */
export const PROACTIVE_TYPES: readonly string[] = ['checkin.due', 'checkin.tracking', 'checkin.inactivity', 'checkin.document-follow-up', 'proactive.observation', 'proactive.digest'];

/** Security notices: separate from engagement controls and never muted (PRO-020). */
export const SECURITY_TYPES: readonly string[] = ['security.new-device', 'security.staff-access'];

/** Time-critical reminders she set for her medicines (M8.2): held in quiet hours, never moved by the limit. */
export const TIMED_TYPES: readonly string[] = ['reminder.medication', 'reminder.medication.detail'];

export const isProactive = (type: string): boolean => PROACTIVE_TYPES.includes(type);

/**
 * Notification kinds that belong to a pregnancy (M12.1 stage C). Such a notification may be created, queued, delivered or
 * kept waiting only while an ongoing pregnancy record exists for her: the creation guard, the dispatch guard and the
 * cancellation when the record stops being ongoing all read this one list. None exists yet; M12.2 to M12.5 add theirs here.
 * The life stage is never read: only the record decides. A pregnancy kind is never a security notice, so every control of hers applies.
 */
export const PREGNANCY_TYPES: Set<string> = new Set();

export const isPregnancyTagged = (type: string): boolean => PREGNANCY_TYPES.has(type);

/** Why a pregnancy notification was refused or closed; no woman's identifier ever goes with it. */
export const PREGNANCY_NOT_ONGOING = 'PREGNANCY_NOT_ONGOING';
