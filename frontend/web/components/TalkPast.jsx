'use client';
import { useRef, useState } from 'react';

import { api } from '../lib/api';
import { many } from '../lib/calendar.js';
import { KEEP, nameOf, shorter, whenSaid } from '../lib/talk.js';
import { HelpNow, Icon, quiet } from './parts.jsx';
import { Space, useSpace } from './space.jsx';

const BIN = 'M5 7h14M10 7V4.500h4V7M7 7l1 12.500h8L17 7M10.500 11v5M13.500 11v5', TABS = [['chats', 'Chats'], ['memory', 'Memory'], ['reads', 'What it reads']], PAGE = 12;
const IDEAS = [['PREFERENCE', 'Keep answers short'], ['PREFERENCE', 'Explain medical words simply'], ['CONTEXT', 'I like to plan my week on Sundays']];
const KEPT = { SESSION_ONLY: 'Each chat is deleted a day after its last message.', DAYS_30: 'Each chat is deleted 30 days after its last message.', DAYS_90: 'Each chat is deleted 90 days after its last message.', UNTIL_DELETED: 'Chats stay until you delete them.' };

/** Her chats, what FEMME AI remembers for her, and which of her records it may read. All of it hers to change or delete. */
export default function TalkPast({ today, night, covered, now, onPick, onGone, onOff, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [tab, setTab] = useState('chats'), [text, setText] = useState(''), picked = useRef('');
  /** The list itself holds no words of hers, so each chat is opened to show its first question. */
  const named = (rows) => Promise.all(rows.map(async (c) => ({ ...c, name: nameOf((await quiet(api('GET', `/ai/conversations/${c.id}`)))?.messages.find((m) => m.role === 'USER')?.content ?? '') })));
  const load = async (quietly) => {
    if (!quietly) setFailed('');
    try {
      const [chats, settings, memory, centre] = await Promise.all([api('GET', `/ai/conversations?limit=${PAGE}`), api('GET', '/ai/settings'), api('GET', '/ai/memory'), api('GET', '/consent/centre')]);
      const rows = (await named(chats.data)).filter((c) => c.name), permit = (k) => centre.purposes.find((p) => p.key === k);
      if (sp.live.current) setData({ rows, more: chats.nextCursor, settings, memory: memory.data, use: memory.inUse, remember: permit('AI_MEMORY_RETENTION'), kinds: permit('AI_CATEGORY_ACCESS'), ai: permit('AI_HEALTH_ASSISTANCE') });
    } catch (error) { if (sp.lost(error)) return; if (quietly) sp.tell('This could not be refreshed.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now. Try again in a moment.'); }
  };
  const sp = useSpace({ covered, stamp: 0, load, up: {}, onChanged, onLog, onClose: (next) => { const to = picked.current; onClose(next); if (to) onPick(to); }, onSignedOut }), { run, tell, open, shut, one, wait, busy, err, sheet } = sp;
  const grant = (p) => (p.decision?.authorised ? null : api('POST', '/consent/grant', { policyId: p.actions?.grantPolicyId ?? p.policy.id, accepted: true }));

  const more = () => run('more', async () => { const next = await api('GET', `/ai/conversations?limit=${PAGE}&cursor=${encodeURIComponent(data.more)}`), rows = (await named(next.data)).filter((c) => c.name); if (sp.live.current) setData((d) => ({ ...d, rows: [...d.rows, ...rows], more: next.nextCursor })); });
  const remove = () => run('gone', async () => { await api('DELETE', `/ai/conversations/${one.id}`); if (!sp.live.current) return; onGone(one.id); setData((d) => ({ ...d, rows: d.rows.filter((c) => c.id !== one.id) })); shut(true); tell('Deleted'); }, true);
  const patch = async (change) => { const settings = await api('PATCH', '/ai/settings', change); if (sp.live.current) setData((d) => ({ ...d, settings })); };
  const keepFor = (k, sure) => { if (k === data.settings.retention) return; if (!sure && shorter(data.settings.retention, k)) return open('keep', k); run('keep', async () => { await patch({ retention: k }); if (!sp.live.current) return; if (sheet) shut(true); await load(true); tell('Saved'); }, !!sure); };
  const remember = () => run('mem', async () => { const on = !data.settings.memoryEnabled; if (on) await grant(data.remember); await patch({ memoryEnabled: on }); await load(true); if (sp.live.current) tell(on ? 'FEMME AI can remember now' : 'Switched off. What it remembered is kept, but not used.'); });
  const add = (kind, words) => run('add', async () => { await api('POST', '/ai/memory', { kind, text: words.trim() }); if (!sp.live.current) return; setText(''); if (sheet) shut(true); await load(true); }, !!sheet);
  const edit = () => run('edit', async () => { await api('PATCH', `/ai/memory/${one.id}`, { text: text.trim() }); if (!sp.live.current) return; shut(true); setText(''); await load(true); tell('Saved'); }, true);
  const forget = (m) => run('forget', async () => { await api('DELETE', `/ai/memory/${m.id}`); if (!sp.live.current) return; if (sheet) shut(true); await load(true); const undo = sp.undone(async () => { await api('POST', '/ai/memory', { kind: m.kind, text: m.text }); await load(true); }); tell('Forgotten', undo); }, !!sheet);
  const kind = (k) => run('kind', async () => { const had = data.settings.categories; await grant(data.kinds); await patch({ categories: had.includes(k) ? had.filter((c) => c !== k) : [...had, k] }); });
  const off = () => run('off', async () => { await api('POST', `/consent/${data.ai.decision.currentDecisionId}/withdraw`); if (!sp.live.current) return; shut(true); onOff(); setTimeout(() => sp.go(), 0); }, true);

  const s = data?.settings, on = !!s?.memoryEnabled;
  const chats = () => <section className="whole">
    {data.rows.length ? <ul className="tpl">{data.rows.map((c) => <li key={c.id}><button onClick={() => { picked.current = c.id; sp.go('ai'); }}><b>{c.name}</b><span className="s">{whenSaid(c.lastMessageAt)}{c.id === now ? ', open now' : ''}</span></button><button className="icon" aria-label={`Delete the chat “${c.name}”`} onClick={() => open('gone', c)}><Icon d={BIN} /></button></li>)}</ul> : <p className="cdbig">No chats yet. What you ask FEMME AI is kept here, for you only.</p>}
    {data.more ? <button className="txt" disabled={wait} onClick={more}>{busy === 'more' ? 'Opening…' : 'Show older chats'}</button> : null}
    <h2 className="tp2">Keep my chats for</h2><div className="chips" role="group" aria-label="Keep my chats for">{KEEP.map(([k, n]) => <button className="chip" key={k} aria-pressed={s.retention === k} disabled={wait} onClick={() => keepFor(k)}>{n}</button>)}</div><p className="foot">{KEPT[s.retention]} Saved records are never touched.</p>
  </section>;
  const memory = () => <section className="whole">
    <button className="sws" role="switch" aria-checked={on} disabled={wait} onClick={remember}><span><b>Remember what I ask it to</b><span className="s">How you like answers, and small things about you. Never symptoms, medicines or results: those stay in your records.</span></span><span className="sk" aria-hidden="true" /></button>
    {data.memory.length ? <ul className="tpl">{data.memory.map((m) => <li key={m.id}><button disabled={!on} onClick={() => { setText(m.text); open('edit', m); }}><b>{m.text}</b><span className="s">{m.kind === 'PREFERENCE' ? 'How you like answers' : 'About you'}</span></button><button className="icon" aria-label={`Forget “${m.text}”`} disabled={wait} onClick={() => forget(m)}><Icon d={BIN} /></button></li>)}</ul> : null}
    {on ? <><div className="tkg"><button className="go" onClick={() => { setText(''); open('add'); }}>Add something</button></div>{data.memory.length ? null : <><h2 className="tp2">For example</h2><div className="chips">{IDEAS.map(([k, t]) => <button className="chip" key={t} disabled={wait} onClick={() => add(k, t)}>{t}</button>)}</div></>}</> : data.memory.length ? <p className="foot">Kept, but not used while this is off. You can still delete them.</p> : null}
    {on ? null : <details className="foot ixd"><summary>Read the full permission</summary><p>{data.remember?.policy?.policyText}</p></details>}
  </section>;
  const reads = () => <section className="whole">
    <p>FEMME AI looks only at the kinds that are switched on here.</p>
    <div className="rhs tpr">{s.catalogue.filter((c) => c.available).map((c) => <button key={c.category} className="sws" role="switch" aria-checked={s.categories.includes(c.category)} disabled={wait} onClick={() => kind(c.category)}><span><b>{c.title}</b><span className="s">{c.description}</span></span><span className="sk" aria-hidden="true" /></button>)}</div>
    <button className="txt" style={{ marginTop: 24 }} onClick={() => open('off')}>Switch FEMME AI off</button>
  </section>;
  const words = (label) => <label className="cdf">{label}<textarea className="inp" maxLength={300} value={text} onChange={(ev) => setText(ev.target.value)} autoFocus /></label>;
  const inside = () => (sheet === 'help' ? <HelpNow resources={sp.help} />
    : sheet === 'gone' ? <><p className="cdo">“{one.name}”</p><p className="cdo">{many(one.messageCount, 'message')} will be deleted. This can’t be undone. What you saved to your records stays.</p>{err ? <p className="err" role="alert">{err}</p> : null}<div className="two"><button className="go" disabled={wait} onClick={remove}>{wait ? 'Deleting…' : 'Delete this chat'}</button><button className="go2" onClick={() => shut()}>Keep it</button></div></>
      : sheet === 'keep' ? <><p className="cdo">Older chats are deleted at once, and this can’t be undone. {KEPT[one]}</p>{err ? <p className="err" role="alert">{err}</p> : null}<div className="two"><button className="go" disabled={wait} onClick={() => keepFor(one, true)}>{wait ? 'Saving…' : 'Keep them shorter'}</button><button className="go2" onClick={() => shut()}>Leave it</button></div></>
        : sheet === 'off' ? <><p className="cdo">It stops reading your records at once. Your chats and your records stay, and you can switch it on again.</p>{err ? <p className="err" role="alert">{err}</p> : null}<div className="two"><button className="go" disabled={wait} onClick={off}>{wait ? 'One moment…' : 'Switch it off'}</button><button className="go2" onClick={() => shut()}>Leave it on</button></div></>
          : <>{words(sheet === 'add' ? 'What should it remember?' : 'Change it')}{err ? <p className="err" role="alert">{err}</p> : null}<div className="two">{sheet === 'add' ? <><button className="go" disabled={wait || !text.trim()} onClick={() => add('PREFERENCE', text)}>How I like answers</button><button className="go2" disabled={wait || !text.trim()} onClick={() => add('CONTEXT', text)}>About me</button></> : <><button className="go" disabled={wait || !text.trim()} onClick={edit}>Save</button><button className="go2" disabled={wait} onClick={() => forget(one)}>Forget it</button></>}</div></>);
  return <Space sp={{ ...sp, tab: (i, name) => (i === 4 ? sp.go('ai') : sp.tab(i, name)) }} root="tk1 tp1" name="Chats and memory" night={night} ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your chats" titles={{ gone: 'Delete this chat?', keep: 'Keep chats for a shorter time?', off: 'Switch FEMME AI off?', add: 'Something to remember', edit: 'What it remembers' }} inside={inside} at={4}>
    {data ? <><div className="tpt whole" role="group" aria-label="Show">{TABS.map(([k, n]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{n}</button>)}</div>{tab === 'chats' ? chats() : tab === 'memory' ? memory() : reads()}</> : null}
  </Space>;
}
