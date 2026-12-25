import { describe, expect, it } from 'vitest';

import { NOTIFICATION_TEMPLATES, render } from '../notification-templates.js';

/** Words that would say something about her health on a locked screen or in a shared inbox (NOT-013/017). */
const HEALTH = /period|menstr|cycle|ovulat|fertil|pregnan|baby|birth|postpartum|contracept|symptom|pain|mood|medicat|medicine|pill|dose|diagnos|condition|pcos|endometri|migraine|thyroid|menopaus|test result|laboratory|lab |health|doctor|clinic|gyna|sex|weight|blood/i;

describe('notification wording (D3, D9, NOT-017)', () => {
  const all = Object.entries(NOTIFICATION_TEMPLATES).flatMap(([type, versions]) => Object.entries(versions).map(([version, template]) => ({ type, version: Number(version), template })));

  // M8.2 added one template that may name what she is reminded of; it is used only on her opt-in (NOT-018).
  const OPT_IN = 'reminder.medication.detail';

  it.each(all.filter((entry) => entry.type !== OPT_IN))('$type version $version says nothing about health and fills only the time', ({ template }) => {
    const text = [template.title, ...template.lines].join('\n');
    expect(text).not.toMatch(HEALTH);
    expect(text.replace('{when}', '')).not.toMatch(/[{}$<>]/);
  });

  it('the opt-in detail fills only the name and the time, with a generic subject, and gives no dose or reason', () => {
    const detail = all.filter((entry) => entry.type === OPT_IN);
    expect(detail).toHaveLength(1);
    const { template } = detail[0];
    expect(template.title).not.toMatch(HEALTH);
    expect(template.title).not.toContain('{');
    expect([...template.lines.join('\n').matchAll(/\{(\w+)\}/g)].map((match) => match[1])).toEqual(['name', 'when']);
    expect(template.lines.join(' ')).not.toMatch(/dosage|strength|reason|condition|prescri/i);
  });

  it('never reads a placeholder inside a filled-in name', () => {
    const message = render('reminder.medication.detail', 1, new Date('2027-01-05T10:00:00Z'), 'UTC', { name: '{when} $& {name}' })!;
    expect(message.lines[0]).toBe('{when} $& {name} is scheduled for 5 January 2027 at 10:00 (UTC).');
  });

  it('gives the time on her clock, and nothing for an unknown template', () => {
    const when = new Date('2027-01-05T10:00:00Z');
    const message = render('security.staff-access', 1, when, 'Asia/Kolkata')!;
    expect(message.lines[0]).toBe('A member of FEMME staff used special access to your records on 5 January 2027 at 15:30 (Asia/Kolkata).');
    expect(render('security.new-device', 1, when, 'Europe/London')!.lines[0]).toContain('5 January 2027 at 10:00 (Europe/London)');
    expect(render('security.new-device', 2, when, 'Europe/London')).toBeNull();
    expect(render('synthetic.unknown', 1, when, 'Europe/London')).toBeNull();
  });
});
