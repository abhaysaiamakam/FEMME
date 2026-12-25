'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/notices.css';
import { api } from '../lib/api';
import { CHOICES, KINDS, LOCK, SIGN_IN, amountsWith, bandsOf, controlFor, kindOf, marksOf, noticeOf, otherClock, quietWords, sorted, whenOf } from '../lib/notices.js';
import { ThemeButton, HelpNow, Icon, Nav, helpResources, quiet } from './parts.jsx';
import { NO_EMAIL } from './Proof.jsx';

const BACK = 'M20 12H4M11 5l-7 7 7 7', RIGHT = 'M9 5l7 7-7 7', X = 'M6 6l12 12M18 6L6 18', LOOK_FOR = 60_000, FIRST = 6;
const reach = (error, words) => `${words} ${error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now.'}`;

/** Notifications: what is waiting, what came before, and when FEMME may reach her. It lies over Today. */
export default function Notices({ onMeds, today, night, covered, stamp, onLog, onCount, onClose, onSignedOut }) {
  const [got, setGot] = useState(null), [failed, setFailed] = useState(''), [now, setNow] = useState(() => Date.now()), [all, setAll] = useState(false);
  const [sheet, setSheet] = useState(''), [kind, setKind] = useState(0), [form, setForm] = useState(null), [suspect, setSuspect] = useState(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [toast, setToast] = useState(''), [help, setHelp] = useState([]);
  const live = useRef(true), timer = useRef(0), from = useRef(null), box = useRef(null), head = useRef(null), closed = useRef(false), then = useRef(''), leave = useRef(null), turn = useRef(0), pages = useRef(1), working = useRef(false);

  // ---- her notifications and her settings
  const lost = (error) => { if (error.status === 401) { onSignedOut(); return true; } return !live.current; };
  const read = async (unread) => {
    const list = [];
    let cursor = null, at = Date.now();
    // as many pages as she opened, and on until everything the bell counts is here
    for (let page = 0; page < 10; page += 1) {
      const reply = await api('GET', `/notifications?limit=50${cursor ? `&cursor=${cursor}` : ''}`);
      list.push(...reply.data); cursor = reply.nextCursor;
      if (!cursor || (page + 1 >= pages.current && sorted(list, at).fresh.length >= unread)) break;
    }
    return { list, more: !!cursor };
  };
  const load = async (again) => {
    const me = turn.current += 1;
    if (!again) setFailed('');
    try {
      const [{ list, more }, settings, prefs] = await Promise.all([api('GET', '/notifications/unread-count').then((r) => read(r.count)), quiet(api('GET', '/notifications/settings')), quiet(api('GET', '/health/profile/me/preferences'))]);
      if (!live.current || me !== turn.current) return;
      const at = Date.now();
      setNow(at); setGot({ list, more, settings, prefs });
      onCount(sorted(list, at).fresh.length);
    } catch (error) {
      if (lost(error) || me !== turn.current) return;
      if (again) tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.');
    }
  };
  useEffect(() => { load(); }, []);
  // one can arrive while she is here
  useEffect(() => {
    const again = () => { if (!document.hidden && !sheet && !covered && !working.current) load(true); }, every = setInterval(again, LOOK_FOR);
    document.addEventListener('visibilitychange', again);
    return () => { clearInterval(every); document.removeEventListener('visibilitychange', again); };
  }, [sheet, covered]);
  const seen = useRef(stamp);
  useEffect(() => { if (stamp !== seen.current) { seen.current = stamp; load(true); } }, [stamp]);
  // the button that opened Quick log goes with its notification, so focus needs somewhere to come back to
  useEffect(() => { if (!covered && got) setTimeout(() => { if (document.activeElement === document.body) head.current?.focus({ preventScroll: true }); }, 0); }, [covered]);

  // one change at a time; a session that has ended goes back to sign-in, anything else is told in words
  const work = async (job, words, inSheet) => {
    if (working.current) return undefined;
    working.current = true; setBusy(true); setErr(''); turn.current += 1; // a refresh already on its way would bring back what this changes
    try { return await job(); } catch (error) {
      if (lost(error)) return undefined;
      const text = error.status === 409 ? 'This was changed somewhere else. FEMME loaded it again; please check it.' : reach(error, words);
      if (inSheet) setErr(text); else tell(text);
      if (error.status) load(true);
      return undefined;
    } finally { working.current = false; if (live.current) setBusy(false); }
  };

  // ---- opening and closing
  useEffect(() => {
    live.current = true;
    head.current?.focus({ preventScroll: true });
    window.history.pushState({ notices: true }, '');
    const pop = () => leave.current();
    window.addEventListener('popstate', pop);
    return () => { live.current = false; clearTimeout(timer.current); window.removeEventListener('popstate', pop); };
  }, []);
  leave.current = () => {
    if (covered || closed.current) return;
    if (sheet) { window.history.pushState({ notices: true }, ''); shut(); return; }
    closed.current = true;
    onClose(then.current);
  };
  const go = (next) => { then.current = next; window.history.back(); };
  useEffect(() => {
    const key = (e) => {
      if (!sheet || covered) return;
      if (e.key === 'Escape') return shut();
      if (e.key !== 'Tab' || !box.current) return;
      const can = [...box.current.querySelectorAll('button:not(:disabled), a[href], input')], first = can[0], end = can.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); end.focus(); } else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [sheet, covered]);

  // ---- small things
  const tell = (words) => { if (!live.current) return; clearTimeout(timer.current); setToast(words); timer.current = setTimeout(() => live.current && setToast(''), 5000); };
  const open = (k) => { if (!sheet) from.current = document.activeElement; setErr(''); setToast(''); setSheet(k); if (k === 'help') helpResources().then((r) => live.current && setHelp(r), lost); };
  const shut = () => {
    if (sheet === 'locked') return onSignedOut(); // her session ended with everyone else's
    setSheet('');
    return setTimeout(() => (from.current?.isConnected ? from.current : head.current)?.focus?.({ preventScroll: true }), 0);
  };

  // ---- one notification
  const { fresh, old } = got ? sorted(got.list, now) : { fresh: [], old: [] };
  const drop = async (list) => {
    const ids = list.map((n) => n.id), gone = [];
    try {
      for (let i = 0; i < ids.length; i += 5) await Promise.all(ids.slice(i, i + 5).map((id) => api('POST', `/notifications/${id}/dismiss`).then(() => gone.push(id))));
    } finally {
      if (live.current && gone.length) {
        const at = new Date().toISOString();
        setGot((g) => ({ ...g, list: g.list.map((n) => (gone.includes(n.id) ? { ...n, dismissedAt: at } : n)) }));
        onCount(fresh.filter((n) => !gone.includes(n.id)).length);
        setTimeout(() => { if (live.current && document.activeElement === document.body) head.current?.focus({ preventScroll: true }); }, 0);
      }
    }
  };
  const clear = (list, words) => work(async () => { await drop(list); if (sheet) shut(); tell(words); }, 'That didn’t clear.');
  const rest = fresh.filter((n) => n.type !== SIGN_IN);
  const act = async (n, to) => {
    if (to === 'docs') return go('docs');
    if (to === 'mine') return clear([n], 'Thank you. Nothing else to do.');
    if (!n.dismissedAt) await work(() => drop([n]), 'That didn’t clear.');
    if (!live.current) return undefined;
    return to === 'med' ? onMeds() : go('follow');
  };
  const doubt = (n) => { setSuspect(n); open('safe'); };
  /** The server locks the account, ends every session, stops her shares and emails the link. This session ends with it. */
  const lock = () => work(async () => { if (NO_EMAIL) { await api('DELETE', '/auth/sessions?keepCurrent=true'); if (live.current) { shut(); tell('Only this device is signed in now.'); } return; } await api('POST', '/auth/lockdown'); if (live.current) setSheet('locked'); }, 'Your account is not locked yet.', true);

  // ---- when FEMME may reach her
  const S = got?.settings, prefs = got?.prefs?.notifications, stands = S && prefs ? KINDS.map(([category]) => kindOf(category, S, prefs, now)) : null;
  const keep = (settings) => setGot((g) => ({ ...g, settings }));
  const putSettings = (body, words) => work(async () => { const next = await api('PUT', '/notifications/settings', { ...body, expectedVersion: S.version ?? 0 }); if (!live.current) return; keep(next); shut(); tell(words(next)); }, 'That didn’t save.', true);
  const keepQuiet = (e) => {
    e.preventDefault();
    if (form.enabled && form.start === form.end) return setErr('Choose two different times.');
    return putSettings({ quietHours: form.enabled ? form : { enabled: false } }, (n) => `${quietWords(n.quietHours)}.`);
  };
  const channels = async (settings) => { const next = await api('PUT', '/health/profile/me/preferences/notifications', { settings }); if (live.current) setGot((g) => ({ ...g, prefs: next })); };
  const choose = (choice, words) => work(async () => {
    const [category, name] = KINDS[kind];
    if (choice !== 'OFF' && !stands[kind].inApp) await channels([{ category, channel: 'IN_APP', enabled: true }]); // news starts switched off
    const next = await api('PUT', `/notifications/categories/${category}`, controlFor(choice, Date.now()));
    if (!live.current) return;
    setNow(Date.now()); keep(next); shut(); tell(`${name}: ${words.toLowerCase()}.`);
  }, 'That didn’t save.', true);
  const mail = () => work(() => channels([{ category: KINDS[kind][0], channel: 'EMAIL', enabled: !stands[kind].mail }]), 'That didn’t save.', true);
  const quietSheet = () => { setForm({ ...S.quietHours }); open('quiet'); };

  // ---- the screen
  const inert = covered || sheet ? { inert: true } : {}, some = all ? fresh : fresh.slice(0, FIRST);
  const [title, under] = { help: ['Get help now'], quiet: ['Quiet hours', 'Nothing arrives in this time. It waits until it’s over.'], most: ['How many a day, at most?', 'The rest wait for the next day.'], kind: [KINDS[kind][1], KINDS[kind][2]],
    safe: ['Let’s keep your account safe', NO_EMAIL ? 'FEMME will sign out every other phone and computer. You stay signed in here. This copy of FEMME sends no email, so it can’t lock the account.' : 'FEMME will lock your account and sign out every phone and computer, this one too. We’ll email you a link to choose a new password. If you share records with a doctor, that stops as well.'],
    locked: ['Your account is locked', 'Check your email for the link to choose a new password. Then sign in again. Your records are safe.'] }[sheet] ?? [''];
  const tab = (i, label) => { if (i === 0) go(''); else if (i === 1) go('calendar'); else if (i === 2) onLog(''); else if (i === 3) go('insights'); else go('ai'); };
  const pick = (on, name, words, tap) => <button className="op" key={name} aria-pressed={on} disabled={busy} onClick={tap}><i className="dot2" aria-hidden="true" /><span className="grow"><b>{name}</b>{words ? <span className="s">{words}</span> : null}</span></button>;

  return (
    <div className={`fm fu nt${night ? ' night' : ''}`}>
      <main className="scroll" {...inert}>
        <header className="dh"><button className="icon" aria-label="Back to Today" onClick={() => go('')}><Icon d={BACK} width={2} /></button><h1 tabIndex={-1} ref={head}>Notifications</h1><button className="help" onClick={() => open('help')}>Help</button><ThemeButton /></header>
        <div className="in">
          {failed ? <section className="whole" role="alert"><h2>Notifications didn’t open</h2><p style={{ margin: '8px 0 14px' }}>{failed}</p><button className="go" onClick={() => load()}>Try again</button></section>
            : !got ? <section className="whole wait1" role="status"><span className="bud" aria-hidden="true" /><p>Opening your notifications</p></section> : (
              <>
                <section className="l" aria-label="New">
                  <div className="lead"><h2 role="status">{fresh.length ? fresh.length === 1 ? 'One new' : `${fresh.length} new` : 'You’re all caught up'}</h2>{rest.length > 1 ? <button className="txt" disabled={busy} onClick={() => clear(rest, rest.length < fresh.length ? 'Cleared. A sign-in stays until you answer it.' : 'Cleared.')}>Clear all</button> : null}</div>
                  {fresh.length ? null : <p className="foot">Nothing is waiting for you.</p>}
                  {some.length ? <ul className="new">{some.map((n) => { const v = noticeOf(n, today, now); return (
                    <li key={n.id}><Icon d={v.d} size={26} width={1.7} />
                      <div><b>{v.a}</b><p>{v.b}</p>{v.go ? <div className="two"><button className="small" disabled={busy} aria-label={`${v.word}: ${v.a}`} onClick={() => act(n, v.go)}>{v.word}</button>{v.no ? <button className="small" disabled={busy} aria-label="No, it was not me" onClick={() => doubt(n)}>No</button> : null}</div> : null}</div>
                      {v.no ? null : <button className="icon x" disabled={busy} aria-label={`Clear: ${v.a}`} onClick={() => clear([n], 'Cleared.')}><Icon d={X} size={20} width={2} /></button>}
                    </li>
                  ); })}</ul> : null}
                  {some.length < fresh.length ? <button className="txt" onClick={() => setAll(true)}>Show all {fresh.length}</button> : null}
                </section>
                {old.length || got.more ? (
                  <section className="l old" aria-label="Earlier"><h2>Earlier</h2>
                    <ul className="lst">{old.slice(0, FIRST * pages.current).map((n) => { const v = noticeOf(n, today, now), inside = <><Icon d={v.d} size={24} width={1.7} /><span className="grow"><b>{v.was ?? v.a}</b><span className="s">{whenOf(n.dueAt, today)}</span></span></>; return <li key={n.id}>{v.go ? <button className="cr" disabled={busy} onClick={() => (v.no ? doubt(n) : act(n, v.go))}>{inside}</button> : <div className="cr">{inside}</div>}</li>; })}</ul>
                    {got.more || old.length > FIRST * pages.current ? <button className="txt" onClick={() => { pages.current += 1; load(true); }}>Show older</button> : null}
                  </section>
                ) : null}
                <section className="col" aria-label="When FEMME may reach you"><div><h2>When FEMME may reach you</h2>
                  {stands ? (
                    <>
                      <button className="sky" aria-label={`Your day from midnight to midnight. ${quietWords(S.quietHours)}. Dots show what arrived today. Change quiet hours`} onClick={quietSheet}><span className="band">{bandsOf(S.quietHours).map((q) => <span className="q" key={q.left} style={q} />)}{marksOf(got.list, today, now).map((left) => <span className="m" key={left} style={{ left }} />)}</span><span className="hrs" aria-hidden="true"><span>Midnight</span><span>Noon</span><span>Midnight</span></span></button>
                      <ul className="lst">
                        <li><button className="cr" onClick={quietSheet}><span className="grow"><b>{quietWords(S.quietHours)}</b><span className="s">{S.quietHours.enabled ? 'What comes then waits until it’s over' : 'FEMME may reach you day and night'}</span></span><Icon d={RIGHT} size={20} width={2} /></button></li>
                        <li><button className="cr" onClick={() => open('most')}><span className="grow"><b>{S.dailyLimit} a day at most</b><span className="s">Medicine reminders are not counted</span></span><Icon d={RIGHT} size={20} width={2} /></button></li>
                        {KINDS.map(([key, name], i) => <li key={key}><button className="cr" onClick={() => { setKind(i); open('kind'); }}><span className="grow"><b>{name}</b><span className="s">{stands[i].words}</span></span><Icon d={RIGHT} size={20} width={2} /></button></li>)}
                        <li><button className="cr" onClick={() => tell('Sign-in warnings can’t be turned off. They protect your account.')}><span className="grow"><b>Account safety</b><span className="s">Always on, day and night</span></span><Icon d={LOCK} size={22} width={1.7} /></button></li>
                      </ul>
                      {otherClock(got.prefs.timeZone, now) ? <p className="foot">Quiet hours use the time in {got.prefs.timeZone.split('/').at(-1).replace(/_/g, ' ')}, not this device’s clock.</p> : null}
                      <button className="txt" onClick={() => go('reminders')}>See all your reminders</button>
                      <p className="foot">For now, notifications arrive here in FEMME, and by email if you choose that. An email’s title never says what it is about.</p>
                    </>
                  ) : <p role="status" className="foot">Your choices could not load. <button className="txt" onClick={() => load(true)}>Try again</button></p>}
                </div></section>
              </>
            )}
        </div>
      </main>
      <Nav hidden={inert} onTab={tab} />
      {sheet ? (
        <>
          <button className="shade" aria-label="Close" tabIndex={-1} onClick={shut} />
          <div className="sheet" role="dialog" aria-modal="true" aria-label={title} ref={box} {...(covered ? { inert: true } : {})}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}><h2 style={{ fontSize: 24 }}>{title}</h2><button className="icon" aria-label="Close" autoFocus onClick={shut}><Icon d={X} width={2} /></button></div>
            {under ? <p className="foot" role={sheet === 'locked' ? 'status' : undefined} style={{ marginTop: 6 }}>{under}</p> : null}
            {sheet === 'help' ? <HelpNow resources={help} /> : null}
            {sheet === 'quiet' ? (
              <form onSubmit={keepQuiet}>
                <div className="sr"><span>Keep quiet hours</span><button type="button" className="sw" role="switch" aria-checked={form.enabled} aria-label="Keep quiet hours" onClick={() => setForm((f) => ({ ...f, enabled: !f.enabled }))}><i /></button></div>
                {form.enabled ? <div className="tt"><label>From<input className="tm" type="time" required value={form.start} onChange={(e) => { const v = e.target.value; if (v) setForm((f) => ({ ...f, start: v })); }} /></label><label>Until<input className="tm" type="time" required value={form.end} onChange={(e) => { const v = e.target.value; if (v) setForm((f) => ({ ...f, end: v })); }} /></label></div> : null}
                <p className="foot">Sign-in warnings still come. For medicines, set an alarm you trust.</p>
                {err ? <p className="err" role="alert">{err}</p> : null}
                <button className="go wide" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
              </form>
            ) : null}
            {sheet === 'most' ? <div className="ops">{amountsWith(S.dailyLimit).map(([n, name]) => pick(n === S.dailyLimit, name, '', () => putSettings({ dailyLimit: n }, () => `${n} a day at most.`)))}</div> : null}
            {sheet === 'kind' ? (
              <>
                <div className="ops">{CHOICES.map(([k, name, words]) => pick(stands[kind].is === k, name, words, () => choose(k, name)))}</div>
                {stands[kind].is === 'LATER' ? <p className="foot">{stands[kind].words}.</p> : null}
                <div className="sr"><span>Also send an email</span><button className="sw" role="switch" aria-checked={stands[kind].mail} aria-label="Also send an email" disabled={busy || stands[kind].is === 'OFF'} onClick={mail}><i /></button></div>
              </>
            ) : null}
            {sheet === 'safe' ? <><button className="go wide" disabled={busy} onClick={lock}>{busy ? 'One moment…' : NO_EMAIL ? 'Sign out everywhere else' : 'Lock my account'}</button><button className="go2 wide" style={{ marginTop: 10 }} disabled={busy} onClick={() => (suspect.dismissedAt ? shut() : clear([suspect], 'Thank you. Nothing else to do.'))}>It was me after all</button></> : null}
            {sheet === 'locked' ? <button className="go wide" onClick={onSignedOut}>Go to sign in</button> : null}
            {err && sheet !== 'quiet' ? <p className="err" role="alert">{err}</p> : null}
          </div>
        </>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}
