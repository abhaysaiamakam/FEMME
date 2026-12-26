// Her year as pages. The server chose and worded what is told; here a line is only parted into a large part and a small one.
const cap = (t) => t.replace(/^./, (c) => c.toUpperCase()), dot = (t) => (t && !/[.!?]$/.test(t) ? `${t}.` : t);
export function part(key, text) {
  let m;
  if (key === 'WHAT_EASED' && (m = /^(.+?): recorded on (.+)$/.exec(text))) return { big: cap(m[1]), small: `You noted it on ${m[2]}` };
  if (key === 'RHYTHM' && (m = /^You recorded (\d+ periods?), (.+)$/.exec(text))) return { big: m[1], small: cap(m[2]) };
  if (key === 'FOUND_OUT' && (m = /^In your records, (.+?)\. (This is .+)$/.exec(text))) return { big: cap(m[1]), small: m[2] };
  if (key === 'NEXT_YEAR' && (m = /^If you would like, (grow your .+?) by (logging .+?)\.$/.exec(text))) return { big: cap(m[1]), small: `${cap(m[2])}, if you would like.` };
  if ((m = /^(Added to your record|First results recorded for): (.+)$/.exec(text))) return { big: m[2].replace(/\.$/, ''), small: `${m[1] === 'Added to your record' ? 'Added to your record this year' : 'First results on your record'}.` };
  return { big: text.replace(/\.$/, ''), small: '' };
}
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** cover, the days, one page for each card, and the garden. A year with nothing in it is only a cover. */
export function pagesOf(wrap) {
  const { daysShownUp: days, monthsShownUp: months } = wrap.share;
  if (!days) return [{ kind: 'none', small: `Your garden for ${wrap.year} starts with the first thing you log.` }];
  return [
    { kind: 'cover', small: wrap.short ? 'A small garden, just planted. It grew from what you logged.' : 'A garden that grew from what you logged.' },
    { kind: 'days', title: 'You showed up for yourself', big: String(days), small: `${days === 1 ? 'day' : 'days'} with something logged, across ${plural(months, 'month')}.` },
    ...wrap.cards.filter((c) => c.key !== 'SHOWING_UP').map((c) => { const [first, ...more] = c.lines.map((l) => part(c.key, l)); return { kind: 'card', title: c.title, ...first, more: more.map((x) => [dot(x.big), x.small].filter(Boolean).join(' ')) }; }),
    { kind: 'garden', big: wrap.short ? 'A good beginning' : 'Your garden' },
  ];
}
/** The same in words, for anyone who would rather read. */
export const inWords = (wrap) => [...wrap.cards.map((c) => ({ title: c.title, lines: c.lines })), ...(wrap.garden.length ? [{ title: 'Your garden', lines: [`${cap(wrap.garden.map((g) => `${g.title.toLowerCase()} (${g.grownBy}, ${plural(g.months, 'month')})`).join(', '))}.`] }] : [])];
export const plantSaid = (g) => `${g.title}: you logged ${g.grownBy} in ${plural(g.months, 'month')}.`;
export const shareTitle = (wrap) => `${plural(wrap.share.daysShownUp, 'day')} of showing up`;
/** Around the turn of the year Today points at it: December for this year, January for the one just over. */
export const yearToTell = (today) => { const [y, m] = today.split('-').map(Number); return m === 12 ? y : m === 1 ? y - 1 : null; };
