'use client';
import { useEffect, useRef, useState } from 'react';

import '../app/year.css';
import { api, picture } from '../lib/api';
import { GROWS, sceneSvg } from '../lib/garden.js';
import { inWords, pagesOf, plantSaid, shareTitle, yearToTell } from '../lib/year.js';
import Garden from './Garden.jsx';
import { Icon, quiet } from './parts.jsx';
import { native, useSpace } from './space.jsx';

const X = 'M6 6l12 12M18 6L6 18', LEFT = 'M15 5l-7 7 7 7', WIDE = 1080, TALL = 1350, NONE = [];
/** The picture for showing others: the garden and how many days she showed up. Nothing about her health is on it. */
async function drawPicture(wrap) {
  const board = document.createElement('canvas'), c = board.getContext('2d'), font = getComputedStyle(document.querySelector('.fm')).fontFamily;
  board.width = WIDE; board.height = TALL;
  const sky = c.createLinearGradient(0, 0, 0, TALL); [[0, '#120824'], [.3, '#4a1c58'], [.5, '#a8456c'], [.62, '#ffab7c'], [.8, '#164a45']].forEach(([at, colour]) => sky.addColorStop(at, colour));
  c.fillStyle = sky; c.fillRect(0, 0, WIDE, TALL);
  const tall = Math.round(TALL * .74), scene = new Image(); scene.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sceneSvg(wrap.share.garden, wrap.share.daysShownUp, WIDE, tall))}`; await scene.decode();
  c.drawImage(scene, 0, TALL - tall, WIDE, tall);
  c.fillStyle = '#fff1e6'; c.font = `500 46px ${font}`; c.fillText(`My ${wrap.year} with FEMME`, 72, 128);
  c.font = `600 96px ${font}`; const lines = ['']; for (const w of shareTitle(wrap).split(' ')) { const next = `${lines.at(-1)} ${w}`.trim(); if (c.measureText(next).width > WIDE - 144) lines.push(w); else lines[lines.length - 1] = next; }
  lines.forEach((l, i) => c.fillText(l, 72, 238 + i * 102));
  return new Promise((done, fail) => board.toBlob((b) => (b ? done(b) : fail(new Error('No picture'))), 'image/png'));
}

/** Her year with FEMME, told in pages while a garden grows from what she logged. */
export default function Year({ today, covered, stamp, onLog, onClose, onSignedOut }) {
  const [year, setYear] = useState(() => yearToTell(today) ?? Number(today.slice(0, 4))), [wrap, setWrap] = useState(null), [before, setBefore] = useState(false), [failed, setFailed] = useState(''), [at, setAt] = useState(0), [picked, setPicked] = useState(''), turn = useRef(0), wanted = useRef(year);
  const load = async (quietly) => {
    const me = turn.current += 1, y = wanted.current;
    if (!quietly) { setFailed(''); setWrap(null); }
    try {
      const got = await api('GET', `/health/wrap?year=${y}`);
      if (!sp.live.current || me !== turn.current) return;
      setWrap(got); setBefore(false);
      if (y > 2020) quiet(api('GET', `/health/wrap?year=${y - 1}`)).then((old) => sp.live.current && me === turn.current && setBefore(!!old?.share.daysShownUp), sp.lost);
    } catch (error) { if (!sp.lost(error) && me === turn.current && !quietly) setFailed(error.status && error.status !== 502 ? error.message : 'FEMME can’t be reached right now. Try again in a moment.'); }
  };
  const sp = useSpace({ covered, stamp, load, up: {}, onChanged: () => {}, onLog, onClose, onSignedOut }), { sheet, open, shut, run, wait, tell } = sp;
  const pages = wrap ? pagesOf(wrap) : [], last = pages.length - 1, page = pages[Math.min(at, last)], garden = wrap?.garden ?? NONE;
  const go = (to) => { setPicked(''); setAt(Math.max(0, Math.min(last, to))); };
  const turnTo = (y) => { wanted.current = y; setYear(y); setAt(0); setPicked(''); load(); };
  useEffect(() => {
    const press = (ev) => { if (sheet || covered || !wrap) return; if (ev.key === 'ArrowRight') go(at + 1); if (ev.key === 'ArrowLeft') go(at - 1); };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [sheet, covered, wrap, at]);
  // a swipe turns the page too
  const from = useRef(null), down = (ev) => { from.current = [ev.clientX, ev.clientY]; }, up = (ev) => { const f = from.current; from.current = null; if (!f || !wrap) return; const dx = ev.clientX - f[0]; if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(ev.clientY - f[1])) go(at + (dx < 0 ? 1 : -1)); };

  const grown = GROWS.filter((k) => garden.some((g) => g.plant === k)), shown = !page || page.kind === 'none' ? [] : grown.slice(0, page.kind === 'garden' ? 9 : Math.max(1, Math.ceil((grown.length * at) / last)));
  const give = (how) => run(how, async () => {
    const blob = await drawPicture(wrap), name = `my-${wrap.year}-with-femme.png`;
    if (native()) { await picture(how, blob, name); if (how === 'save') { shut(true); tell('The picture is in your photos'); } return; }
    const file = new File([blob], name, { type: 'image/png' });
    if (how === 'share' && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch (error) { if (error.name !== 'AbortError') throw error; } return; }
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    shut(true); tell('The picture is saved on this device');
  }, true);

  const inert = sheet || covered ? { inert: true } : {}, titles = { list: `Your ${year} in words`, share: 'Show someone' }, one = picked && garden.find((g) => g.plant === picked);
  return (
    <div className="fm fu sg night wr">
      <Garden key={year} garden={garden} days={wrap?.share.daysShownUp ?? 0} shown={shown} picked={page?.kind === 'garden' ? picked : ''} still={!!sheet || covered} />
      <header className="bar" {...inert}>
        <div className="dots" role="img" aria-label={page ? `Page ${at + 1} of ${pages.length}` : ''}>{pages.length > 1 ? pages.map((_, i) => <i key={i} className={i <= at ? 'on' : ''} />) : null}</div>
        {wrap && page.kind !== 'none' ? <button className="txt" onClick={() => open('list')}>Read as a list</button> : null}
        <button className="icon" aria-label="Close" onClick={() => sp.go()}><Icon d={X} width={2} /></button>
      </header>
      <main aria-live="polite" onPointerDown={down} onPointerUp={up} {...inert}>
        {failed ? <section className="tell" role="alert"><h1 className="mid">This didn’t open</h1><p className="t">{failed}</p></section>
          : !page ? <section className="tell"><h1 className="mid" ref={sp.head} tabIndex={-1}>Growing your {year}</h1></section>
            : <section className="tell" key={`${year}-${at}`}>
              {page.kind === 'cover' || page.kind === 'none' ? <><p className="k">{year}</p><h1 ref={sp.head} tabIndex={-1}>Your year with FEMME</h1></> : page.kind === 'garden' ? <h1 className="mid">{page.big}</h1> : <><p className="k">{page.title}</p><h1 className={page.kind === 'days' ? 'dys' : `mid${page.big.length > 60 ? ' long' : ''}`}>{page.big}</h1></>}
              {page.kind === 'garden' ? <><p className="t">{one ? plantSaid(one) : 'Tap a plant to see what grew it.'}</p><div className="chips" role="group" aria-label="Plants">{grown.map((k) => <button key={k} className="chip" aria-pressed={picked === k} onClick={() => setPicked(picked === k ? '' : k)}>{garden.find((g) => g.plant === k).title}</button>)}</div></> : page.small ? <p className="t">{page.small}</p> : null}
              {page.more?.map((m) => <p className="t also" key={m}>{m}</p>)}
            </section>}
      </main>
      <footer className="foot2" {...inert}>
        {failed ? <button className="go" onClick={() => load()}>Try again</button> : !page ? null
          : page.kind === 'none' ? <button className="go" onClick={() => sp.go('log')}>Log something</button>
            : page.kind === 'cover' ? <button className="go" onClick={() => go(1)}>Begin</button>
              : <><button className="rnd" aria-label="Back" onClick={() => go(at - 1)}><Icon d={LEFT} width={2} /></button>{page.kind === 'garden' ? <><button className="go" onClick={() => open('share')}>Show someone</button><button className="txt" onClick={() => go(0)}>Again</button></> : <button className="go" onClick={() => go(at + 1)}>Next</button>}</>}
        {page && at === 0 && before ? <button className="txt" onClick={() => turnTo(year - 1)}>See {year - 1}</button> : null}
        {page && at === 0 && !before && year < Number(today.slice(0, 4)) ? <button className="txt" onClick={() => turnTo(year + 1)}>See {year + 1}</button> : null}
      </footer>
      {titles[sheet] ? <>
        <button className="shade" aria-label="Close" tabIndex={-1} onClick={() => shut()} />
        <div className="sheet" role="dialog" aria-modal="true" aria-label={titles[sheet]} ref={sp.box}>
          <div className="wrh"><h2>{titles[sheet]}</h2><button className="icon" aria-label="Close" autoFocus onClick={() => shut()}><Icon d={X} width={2} /></button></div>
          {sheet === 'list' ? <><ul className="lst">{inWords(wrap).map((o) => <li key={o.title}><b>{o.title}</b>{o.lines.map((l) => <span key={l}>{l}</span>)}</li>)}</ul><p className="foot">{wrap.notice}</p></> : <>
            <div className="post"><img className="pic" alt="" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(sceneSvg(wrap.share.garden, wrap.share.daysShownUp, 640, 592))}`} /><div>My {wrap.year} with FEMME<b>{shareTitle(wrap)}</b></div></div>
            <p className="foot">Only this picture. No symptoms, conditions, dates or patterns are on it.</p>
            {sp.err ? <p className="err" role="alert">{sp.err}</p> : null}
            <div className="wrb"><button className="go" disabled={wait} onClick={() => give('share')}>Share</button><button className="go2" disabled={wait} onClick={() => give('save')}>Save picture</button></div></>}
        </div>
      </> : null}
      {sp.toast ? <div className="toast" role="status"><span>{sp.toast.what}</span></div> : null}
    </div>
  );
}
