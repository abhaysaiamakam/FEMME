'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/followups.css';
import '../app/signs.css';
import '../app/mood.css';
import '../app/everyday.css';
import '../app/conditions.css';
import '../app/pcos.css';
import '../app/birth.css';
import { api, openFile } from '../lib/api';
import { MOMENTS, STARTS, againOf, altOf, fit, pagesOf, placeIn, thenNow, whenOf } from '../lib/book.js';
import { say } from '../lib/calendar.js';
import { HelpNow, Icon } from './parts.jsx';
import { Space, useSpace } from './space.jsx';

const PEN = 'M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19zM14 6.500l3.500 3.500', CAM = 'M4 8h3.500L9 5.500h6L16.500 8H20v11H4zM12 16.500a3.250 3.250 0 1 0 0-6.500 3.250 3.250 0 0 0 0 6.500', STAR = 'M12 4l2.300 5.100 5.500.600-4.100 3.700 1.200 5.500L12 16.100 7.100 18.900l1.200-5.500L4.200 9.700l5.500-.600z';
const WORDS = '/health/journal', KINDS = [['', 'Everything'], ['photo', 'Pictures'], ['words', 'Words'], ['moment', 'Moments']];
const localDay = (iso) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

/** A picture made small enough to send, turned the right way up. What the camera wrote into it stays behind. */
async function smaller(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }), [w, h] = fit(bmp.width, bmp.height), c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(bmp, 0, 0, w, h); bmp.close();
    const blob = await new Promise((done) => c.toBlob(done, 'image/jpeg', 0.86)); if (blob) return new File([blob], 'picture.jpg', { type: 'image/jpeg' });
  } catch { /* the server says what it cannot read */ }
  return file;
}

/** One of her pictures, fetched when it comes near the screen and dropped when the book closes. */
function Shot({ photo, alt, kept, onLost }) {
  const box = useRef(null), [url, setUrl] = useState(kept.get(photo.id) ?? ''), [bad, setBad] = useState(false), [turn, setTurn] = useState(0);
  useEffect(() => {
    if (kept.has(photo.id)) { setUrl(kept.get(photo.id)); return; }
    let live = true;
    const see = new IntersectionObserver((found) => {
      if (!found.some((e) => e.isIntersecting)) return;
      see.disconnect();
      openFile(photo.file).then((blob) => { if (!live) return; if (!kept.has(photo.id)) kept.set(photo.id, URL.createObjectURL(blob)); setUrl(kept.get(photo.id)); }, (error) => { if (!live) return; if (error.status === 401) onLost(); else setBad(true); });
    }, { rootMargin: '400px' });
    see.observe(box.current);
    return () => { live = false; see.disconnect(); };
  }, [photo.id, turn]);
  return <span className="jrs" ref={box}>{url ? <img src={url} alt={alt} /> : <span className="jrw" role="status">{bad ? 'This picture didn’t open' : <span className="vh">Opening a picture</span>}</span>}{bad && !url ? <button className="txt" onClick={(e) => { e.stopPropagation(); setBad(false); setTurn(turn + 1); }}>Try again</button> : null}</span>;
}

/** Her pregnancy book: what she wrote, her pictures and her moments, by week. Only she can open it. */
export default function Book({ today, pregnancyId, night, covered, stamp, onLog, onChanged, onClose, onSignedOut }) {
  const [data, setData] = useState(null), [failed, setFailed] = useState(''), [only, setOnly] = useState(''), [form, setForm] = useState({}), turnNo = useRef(0), pick = useRef(null), draft = useRef(''), kept = useRef(new Map()), HOME = `/health/pregnancy/${pregnancyId}`;
  const load = async (quietly) => {
    const me = turnNo.current += 1;
    if (!quietly) { setFailed(''); setData(null); }
    try {
      const [book, photos, moments] = await Promise.all([api('GET', `${HOME}/journal`), api('GET', `${HOME}/photos`), api('GET', `${HOME}/milestones`)]);
      // her words come from the journal itself, newest first, until every page of this pregnancy is found
      const words = [], need = new Set(book.data.map((d) => d.id));
      for (let next = '', i = 0; i < 20 && (book.range ? need.size : i < 1); i += 1) { const got = await api('GET', `${WORDS}?limit=100${next ? `&cursor=${encodeURIComponent(next)}` : ''}`); for (const w of got.data) { words.push(w); need.delete(w.id); } next = got.nextCursor; if (!next) break; }
      if (!sp.live.current || me !== turnNo.current) return;
      setData({ from: book.range?.from ?? null, dates: book.range ? book.data : words.map((w) => ({ id: w.id, date: w.occurredAt ? localDay(w.occurredAt) : String(w.occurredOn?.value ?? w.createdAt).slice(0, 10) })), words, photos: photos.data, moments: moments.data });
    } catch (error) {
      if (sp.lost(error) || me !== turnNo.current) return;
      if (quietly) sp.tell('This could not be refreshed. What you see may be a little old.'); else setFailed(error.status ? error.message : 'FEMME can’t be reached right now.');
    }
  };
  const sp = useSpace({ covered, stamp, load, up: { drop: 'one' }, onChanged, onLog, onClose, onSignedOut }), { run, tell, undone, changed, open, shut, setErr, setSheet, wait, busy, err, one, sheet } = sp;
  useEffect(() => () => { for (const url of kept.current.values()) URL.revokeObjectURL(url); kept.current.clear(); }, []);
  useEffect(() => { if (sheet !== 'photo' && form.url && !busy) { URL.revokeObjectURL(form.url); setForm((f) => ({ ...f, url: '', file: null })); } }, [sheet, busy]);

  const set = (part) => { setErr(''); setForm((f) => ({ ...f, ...part })); };
  const write = (x) => { const day = x?.day ?? today; setForm({ id: x?.id ?? '', text: x?.it.content ?? draft.current, day, was: x }); if (x) { setErr(''); setSheet('words'); } else open('words'); };
  const moment = (x) => { setForm({ id: x?.id ?? '', text: x?.it.title ?? '', day: x?.day ?? today, was: x }); if (x) { setErr(''); setSheet('moment'); } else open('moment'); };
  const chosen = async (ev) => {
    const got = ev.target.files?.[0]; ev.target.value = ''; if (!got) return;
    if (got.type && !got.type.startsWith('image/')) return tell('Choose a picture.');
    const taken = got.lastModified ? localDay(got.lastModified) : today, file = await smaller(got); if (!sp.live.current) return;
    setForm({ id: '', text: '', day: taken <= today && (!data?.from || taken >= data.from) ? taken : today, file, url: URL.createObjectURL(file) }); open('photo');
  };
  const caption = (x) => { setForm({ id: x.id, text: x.it.caption ?? '', day: x.day, was: x }); setErr(''); setSheet('photo'); };
  const badDay = () => (!form.day ? 'Choose the day.' : form.day > today ? 'That day is still to come. Check the date.' : '');
  const finish = async (said, undo) => { if (!sp.live.current) return; shut(true); changed(); await load(true); tell(said, undo && undone(async () => { await undo(); await load(true); })); };

  const saveWords = () => {
    const content = (form.text ?? '').trim(), bad = !content ? 'Write a few words first.' : badDay(); if (bad) return setErr(bad);
    run('save', async () => {
      if (!form.id) { const got = await api('POST', WORDS, { content, ...whenOf(form.day, today) }, form.key ??= crypto.randomUUID()); draft.current = ''; return finish('Saved in your journal', () => api('DELETE', `${WORDS}/${got.id}`)); }
      const was = form.was, moved = form.day !== was.day, got = await api('PATCH', `${WORDS}/${form.id}`, { content, ...(moved ? { occurredOn: { value: form.day, precision: 'DAY' } } : {}), expectedRevision: was.it.revision });
      return finish('Changed', moved ? null : () => api('PATCH', `${WORDS}/${form.id}`, { content: was.it.content, expectedRevision: got.revision }));
    }, true);
  };
  const saveMoment = () => {
    const title = (form.text ?? '').trim(), bad = !title ? 'Give the moment a name.' : badDay(); if (bad) return setErr(bad);
    run('save', async () => {
      if (!form.id) { const got = await sp.once(`${HOME}/milestones`, { title, day: form.day }); return finish('Moment added', () => api('DELETE', `${HOME}/milestones/${got.id}`)); }
      const was = form.was.it, got = await api('PATCH', `${HOME}/milestones/${form.id}`, { title, day: form.day, expectedRevision: was.revision });
      return finish('Changed', () => api('PATCH', `${HOME}/milestones/${form.id}`, { title: was.title, day: was.day, expectedRevision: got.revision }));
    }, true);
  };
  const savePhoto = () => {
    const text = (form.text ?? '').trim(), bad = badDay(); if (bad) return setErr(bad);
    run('save', async () => {
      if (form.id) { const was = form.was.it, got = await api('PATCH', `${HOME}/photos/${form.id}`, { day: form.day, caption: text || null, expectedRevision: was.revision }); return finish('Changed', () => api('PATCH', `${HOME}/photos/${form.id}`, { day: was.day, caption: was.caption, expectedRevision: got.revision })); }
      const body = new FormData(); body.set('day', form.day); if (text) body.set('caption', text); body.set('file', form.file, form.file.name);
      let got; try { got = await api('POST', `${HOME}/photos`, body); } catch (error) { if (error.status === 409 || error.status === 413) { setErr(error.status === 413 ? 'This picture is too large. Choose a smaller one.' : `${error.message}.`); return; } throw error; }
      return finish('Picture added', () => api('DELETE', `${HOME}/photos/${got.id}`));
    }, true);
  };
  const drop = () => run('drop', async () => {
    const x = one;
    if (x.kind === 'photo') { await api('DELETE', `${HOME}/photos/${x.id}`); return finish('Picture deleted'); }
    if (x.kind === 'moment') { await api('DELETE', `${HOME}/milestones/${x.id}`); return finish('Deleted', () => api('POST', `${HOME}/milestones`, { title: x.it.title, day: x.day }, crypto.randomUUID())); }
    await api('DELETE', `${WORDS}/${x.id}`); return finish('Deleted', () => api('POST', WORDS, againOf(x.it, x.day), crypto.randomUUID()));
  }, true);

  // ---- the page
  const from = data?.from ?? null, pages = data ? pagesOf(data, from, only) : [], pair = data && !only ? thenNow(data.photos, from) : null, some = data && (data.dates.length || data.photos.length || data.moments.length);
  const wrong = err ? <p className="err" role="alert">{err}</p> : null, shot = (p) => <Shot photo={p} alt={altOf(p, from)} kept={kept.current} onLost={onSignedOut} />;
  const adds = <div className="jra"><button onClick={() => write()}><Icon d={PEN} size={24} /><span>Write</span></button><button onClick={() => pick.current.click()}><Icon d={CAM} size={24} /><span>Picture</span></button><button onClick={() => moment()}><Icon d={STAR} size={24} /><span>Moment</span></button></div>;
  const entry = (x) => (x.kind === 'photo' ? <li key={x.id} className="ph"><button onClick={() => open('one', x)}>{shot(x.it)}<span className="cp">{x.it.caption ? <b>{x.it.caption}</b> : null}<span className="s">{say.date(x.day)}</span></span></button></li>
    : x.kind === 'moment' ? <li key={x.id} className="mo"><button onClick={() => open('one', x)}><Icon d={STAR} size={24} /><span><b>{x.it.title}</b><span className="s">{say.date(x.day)}</span></span></button></li>
      : <li key={x.id} className="wo"><button onClick={() => open('one', x)}><span className="tx">{x.it.content}</span><span className="s">{say.date(x.day)}</span></button></li>);
  const page = () => <>
    <div className="jrm">{pair ? <figure className="jrp" aria-label="Then and now">{pair.map((p) => <div key={p.id}>{shot(p)}<figcaption>{p.name}</figcaption></div>)}</figure> : <h2 className="fph">{some ? 'Your weeks, kept' : 'A book of these months'}</h2>}{adds}
      {some ? null : <p className="cdo">A picture, a few words, a day you want to remember. FEMME puts each one in its week.</p>}<p className="foot">Only you can open this. FEMME AI and shared summaries never read your journal or pictures.</p></div>
    <div className="wkr">{some ? <div className="chips" role="group" aria-label="What to see">{KINDS.map(([k, n]) => <button key={k} className="chip" aria-pressed={only === k} onClick={() => setOnly(k)}>{n}</button>)}</div> : null}
      {pages.map((g) => <section className="jrg" key={g.name} aria-label={g.name}><h2>{g.name}</h2><ul>{g.list.map(entry)}</ul></section>)}{some && !pages.length ? <p className="cdo">Nothing here yet.</p> : null}</div></>;

  // ---- the sheets
  const dayBox = (name) => <label className="cdf">{name}<input className="inp" type="date" max={today} value={form.day ?? ''} onChange={(e) => set({ day: e.target.value })} /></label>;
  const saving = (work) => <>{wrong}<div className="two"><button className="go" disabled={wait} onClick={work}>{busy === 'save' ? 'Saving…' : 'Save'}</button></div></>;
  const inside = () => {
    if (sheet === 'help') return <HelpNow resources={sp.help} />;
    if (sheet === 'words') return <>{form.id ? null : <div className="chips" role="group" aria-label="Ways to begin">{STARTS.map((s) => <button key={s} className="chip" onClick={() => set({ text: `${form.text?.trim() ? `${form.text.trimEnd()}\n` : ''}${s}` })}>{s.replace(/: $/, '')}</button>)}</div>}<label className="cdf">Your words<textarea className="inp jrt" maxLength={10000} value={form.text ?? ''} onChange={(e) => { set({ text: e.target.value }); if (!form.id) draft.current = e.target.value; }} /></label>{dayBox('Which day?')}{saving(saveWords)}</>;
    if (sheet === 'moment') return <>{form.id ? null : <div className="chips" role="group" aria-label="Moments to choose from">{MOMENTS.map((m) => <button key={m} className="chip" aria-pressed={form.text === m} onClick={() => set({ text: m })}>{m}</button>)}</div>}<label className="cdf">What happened?<input className="inp" autoComplete="off" maxLength={120} value={form.text ?? ''} onChange={(e) => set({ text: e.target.value })} /></label>{dayBox('Which day?')}{saving(saveMoment)}</>;
    if (sheet === 'photo') return <>{form.url ? <img className="jrv" src={form.url} alt="The picture you chose" /> : null}<label className="cdf">A line under it <span>Only if you like</span><input className="inp" autoComplete="off" maxLength={200} value={form.text ?? ''} onChange={(e) => set({ text: e.target.value })} /></label>{dayBox('Which day is it from?')}{form.id ? null : <p className="foot">The place, time and phone model your camera writes into a picture are taken out before it is kept.</p>}{saving(savePhoto)}</>;
    if (sheet === 'one' && one) return <>{one.kind === 'photo' ? shot(one.it) : null}{one.kind === 'photo' && one.it.caption ? <p className="cdo">{one.it.caption}</p> : null}{one.kind === 'words' ? <p className="jrx">{one.it.content}</p> : null}<p className="cdo s">{say.long(one.day)}</p><div className="cde"><button className="txt" onClick={() => (one.kind === 'words' ? write(one) : one.kind === 'moment' ? moment(one) : caption(one))}>Change this</button><button className="txt" onClick={() => { setErr(''); setSheet('drop'); }}>Delete</button></div></>;
    if (sheet === 'drop') return <><p className="cdo">{one.kind === 'photo' ? 'The picture is removed from FEMME for good. This can’t be undone.' : 'It goes from your book.'}</p>{wrong}<div className="two"><button className="go" disabled={wait} onClick={drop}>{busy === 'drop' ? 'Deleting…' : 'Delete'}</button><button className="ln" onClick={() => setSheet('one')}>Keep it</button></div></>;
    return null;
  };
  return <><Space sp={sp} root="jr1" name="Journal and photos" night={night} ready={failed ? 'failed' : data ? 'open' : 'wait'} failed={failed} onRetry={() => load()} opening="Opening your book" titles={{ words: form.id ? 'Change your words' : 'Write in your journal', moment: form.id ? 'Change this moment' : 'A moment to keep', photo: form.id ? 'Change this picture' : 'Add this picture', one: one ? (one.kind === 'moment' ? one.it.title : placeIn(one.day, from)) : '', drop: 'Delete this?' }} inside={inside}>{data ? page() : null}</Space><input ref={pick} type="file" accept="image/*" hidden tabIndex={-1} aria-hidden="true" onChange={chosen} /></>;
}
