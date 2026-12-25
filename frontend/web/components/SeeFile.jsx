'use client';
import { useEffect, useRef, useState } from 'react';

import { base64Of, drawPage, openFile } from '../lib/api';
import { native } from './space.jsx';

const MOST_PAGES = 30;

/** The paper itself: a picture as it is, a PDF in the browser's own reader, and on the phone page by page. It is let go when she leaves. */
export default function SeeFile({ id, mime, name, path = `/health/documents/${id}/download`, onSignedOut }) {
  const [url, setUrl] = useState(''), [pages, setPages] = useState([]), [count, setCount] = useState(0), [err, setErr] = useState(''), [turn, setTurn] = useState(0), kept = useRef('');
  const drawn = native() && mime === 'application/pdf';
  useEffect(() => {
    let live = true;
    setErr(''); setPages([]); setCount(0);
    (async () => {
      try {
        const file = await openFile(path);
        if (!live) return;
        if (!drawn) { kept.current = URL.createObjectURL(file.type === mime ? file : new Blob([file], { type: mime })); setUrl(kept.current); return; }
        const data = await base64Of(file);
        for (let n = 1, all = 1; n <= Math.min(all, MOST_PAGES) && live; n += 1) { const got = await drawPage(data, n); all = got.pages; if (live) { setCount(got.pages); setPages((p) => [...p, got.image]); } }
      } catch (error) { if (error.status === 401) onSignedOut(); else if (live) setErr(error.status ? error.message : 'This file could not be shown. Try again.'); }
    })();
    return () => { live = false; if (kept.current) URL.revokeObjectURL(kept.current); kept.current = ''; setUrl(''); };
  }, [path, turn]);
  if (err) return <><p className="err" role="alert">{err}</p><button className="txt" onClick={() => setTurn(turn + 1)}>Try again</button></>;
  if (drawn) return <div className="dcs">{pages.map((image, i) => <img key={i} src={`data:image/png;base64,${image}`} alt={`Page ${i + 1} of ${count}`} />)}{!count || pages.length < Math.min(count, MOST_PAGES) ? <p className="cdo" role="status">Opening the pages…</p> : count > MOST_PAGES ? <p className="cdo s">The first {MOST_PAGES} of {count} pages are shown here. The whole file opens on the website.</p> : null}</div>;
  if (!url) return <p className="cdo" role="status">Opening the file…</p>;
  if (mime !== 'application/pdf') return <div className="dcs"><img src={url} alt={`The picture you added: ${name}`} /></div>;
  const away = <a className="txt dco" href={url} target="_blank" rel="noopener">Open it in a new tab</a>;
  return navigator.pdfViewerEnabled ? <div className="dcs"><iframe src={`${url}#view=FitH&navpanes=0`} title={`Your document: ${name}`} />{away}</div> : <><p className="cdo">This browser cannot show a PDF inside a page.</p><a className="txt dco" href={url} download={name}>Open the file</a></>;
}
