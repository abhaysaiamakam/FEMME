'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/endo.css';
import '../app/you.css';
import '../app/trust.css';
import '../app/settings.css';
import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { ASKED, TOPICS, forHer, found, partsOf, shelvesOf, topicOf, weekOf } from '../lib/learn.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { RIGHT, Space, useSpace } from './space.jsx';
import { canSpeak, hush, speak } from '../lib/voice.js';

const FIND = 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.500 15.500L20 20';

/** Short articles that fit her, by shelf, and answers about FEMME. Nothing about what she reads or looks for is kept. */
export default function Learn({ today, stage, weeks, cycleDay, night, covered, stamp, onOpen, onLog, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [shelf, setShelf] = useState(''), [text, setText] = useState(''), [saying, setSaying] = useState(false), turnNo = useRef(0), weekBox = useRef(null);
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setData(null); }
    try {
      const conditions = quiet(api('GET', '/health/conditions')), list = [];
      let cursor = '';
      for (let page = 0; page < 10; page += 1) {
        let got;
        // where no reviewed texts are served there are none to show, and the answers about FEMME still are
        try { got = await api('GET', `/content?language=en&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`); } catch (error) { if (error.status === 404) break; throw error; }
        list.push(...got.data); cursor = got.nextCursor;
        if (!cursor) break;
      }
      const codes = ((await conditions) ?? []).filter((c) => c.status !== 'RESOLVED').map((c) => c.termCode);
      if (sp.live.current && me === turnNo.current) setData({ list, codes });
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const up = () => { if (!shelf && !text) return false; setShelf(''); setText(''); setTimeout(() => sp.head.current?.focus({ preventScroll: true }), 0); return true; };
  const sp = useSpace({ covered, stamp, load, up: {}, back: up, onChanged: () => {}, onLog, onClose, onSignedOut }), { run, err, one, sheet } = sp;
  useEffect(() => { if (sheet !== 'see') { hush(); setSaying(false); } }, [sheet]);
  useEffect(() => hush, []);
  const read = (a) => { sp.open('see', { key: a.key, title: a.title }); run('read', async () => { const got = await api('GET', `/content/${a.key}?language=en`); if (sp.live.current) sp.setOne(got); }, true); };

  const shelves = useMemo(() => (data ? shelvesOf(data.list, { stage, codes: data.codes }) : []), [data, stage]), hers = useMemo(() => (data ? forHer(data.list, { stage, weeks, codes: data.codes, cycleDay, today }) : []), [data, stage, weeks, cycleDay, today]), hits = data ? found(data.list, text) : null, on = shelves.find((s) => s.key === shelf);
  useEffect(() => { const b = weekBox.current?.querySelector('.now'); if (b) weekBox.current.scrollLeft = b.offsetLeft - weekBox.current.clientWidth / 2 + b.clientWidth / 2; }, [shelf]);
  const chev = <Icon d={RIGHT} size={20} width={2} />, row = (a, why) => <li key={a.key}><button onClick={() => read(a)}><span><b>{a.title}</b>{why ? <span className="s">{why}</span> : null}</span>{chev}</button></li>;
  const answer = ([q, a, [to, name]]) => <details className="lra" key={q}><summary><span>{q}</span>{chev}</summary><p>{a}</p><button className="txt" onClick={() => onOpen(to)}>{name}</button></details>;
  const book = hers[0], byWeek = on?.list.filter((a) => weekOf(a.key)) ?? [], rest = on?.list.filter((a) => !weekOf(a.key)) ?? [];
  const page = () => <>
    <div className="yum"><label className="lrf"><Icon d={FIND} size={24} width={2} /><span className="vh">Search articles and answers</span><input type="search" placeholder="Search" autoComplete="off" maxLength={60} value={text} onChange={(e) => { setText(e.target.value); setShelf(''); }} /></label>
      {!hits && !on && book ? <><button className="lrb" onClick={() => read(book)}><span className="s">{book.why}</span><b>{book.title}</b><u>Read it</u></button>{hers.length > 1 ? <ul className="yul lrh">{hers.slice(1).map((a) => row(a, a.why))}</ul> : null}</> : null}
      {on ? <section className="lrt" aria-label={on.name}><Icon d={on.d} size={64} width={1.2} /><h2 className="fph">{on.name}</h2><p className="cdo">{many(on.list.length, 'short article')}</p><button className="txt" onClick={up}>All shelves</button></section> : null}
      {hits ? <p className="cdo" role="status">{hits.reads.length + hits.asked.length ? `${many(hits.reads.length, 'article')} and ${many(hits.asked.length, 'answer')}` : 'Nothing found. Try another word.'}</p> : null}</div>
    <div className="wkr">{hits ? <>{hits.reads.length ? <section aria-label="Articles"><h2>Articles</h2><ul className="yul">{hits.reads.map((a) => row(a, TOPICS.find(([k]) => k === topicOf(a))?.[1]))}</ul></section> : null}{hits.asked.length ? <section aria-label="Answers"><h2>Answers</h2>{hits.asked.map(answer)}</section> : null}</>
      : on ? <>{byWeek.length ? <section aria-label="Week by week"><h2>Week by week</h2><div className="lrw" ref={weekBox}>{byWeek.map((a) => { const n = weekOf(a.key), now = stage === 'PREGNANT' && n === weeks; return <button key={a.key} className={now ? 'now' : undefined} aria-label={`Week ${n}${now ? ', your week' : ''}`} onClick={() => read(a)}>{n}</button>; })}</div>{stage === 'PREGNANT' && weeks ? <p className="foot">You are in week {weeks}.</p> : null}</section> : null}<section aria-label="Articles">{byWeek.length ? <h2>More to read</h2> : null}<ul className="yul">{rest.map((a) => row(a))}</ul></section></>
        : <>{shelves.length ? <section aria-label="Shelves"><h2>Look around</h2><ul className="lrs">{shelves.map((s) => <li key={s.key}><button onClick={() => { setShelf(s.key); setTimeout(() => sp.head.current?.focus(), 0); }}><Icon d={s.d} size={34} width={1.5} /><b>{s.name}</b><span className="s">{s.mine ? 'For you' : s.list.length}</span></button></li>)}</ul></section> : <p className="cdo">There are no articles yet. The answers below are about FEMME itself.</p>}
          <section aria-label="Questions about FEMME"><h2>Questions about FEMME</h2>{ASKED.map(answer)}<button className="ln trg" onClick={() => sp.open('help')}>I need help now</button></section></>}
      <p className="foot lrn">FEMME does not keep what you read or search for here.</p></div></>;

  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet !== 'see' || !one) return null;
    if (!one.body) return err ? <><p className="err" role="alert">{err}</p><div className="two"><button className="go" onClick={() => read(one)}>Try again</button></div></> : <p className="cdo" role="status">Opening…</p>;
    const p = partsOf(one.body), all = [one.title, ...p.text, p.care].join('. ');
    return <article className="lrr">{canSpeak() ? <button className="ln" aria-pressed={saying} onClick={() => { if (saying) { hush(); setSaying(false); } else setSaying(speak(all, () => sp.live.current && setSaying(false))); }}>{saying ? 'Stop reading' : 'Read it to me'}</button> : null}
      {p.text.map((t) => { const [name, rest1] = one.body.includes('\n') && t.includes(': ') ? [t.slice(0, t.indexOf(':')), t.slice(t.indexOf(':') + 2)] : ['', t]; return <p key={t}>{name ? <b>{name}. </b> : null}{rest1}</p>; })}
      {p.care ? <aside><h3>When to get help</h3><p>{p.care}</p><button className="txt" onClick={() => sp.open('help')}>Who to call</button></aside> : null}
      {one.sources?.length ? <p className="foot">Written from: {one.sources.map((s) => s.title).join('. ')}.</p> : null}{p.notes ? <p className="foot">{p.notes}</p> : null}</article>;
  };
  return <Space sp={sp} root="yu1 dr1 pf1 tr1 lr1" name="Help and learn" night={night} ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening the shelves" titles={{ see: one?.title }} inside={inside}>{data ? page() : null}</Space>;
}
