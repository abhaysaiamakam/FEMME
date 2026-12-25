'use client';
import { useEffect } from 'react';

/** FEMME as a phone shows it. On a real phone there is nothing to frame, so it goes straight to the website. */
export default function PhoneView() {
  useEffect(() => { if (window.innerWidth < 600) window.location.replace('/'); }, []);
  return (
    <main style={{ minHeight: '100dvh', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 48, padding: 16, boxSizing: 'border-box', background: '#f6dccb', color: '#3a0f1d', fontFamily: "'Anek Latin', sans-serif" }}>
      <iframe src="/" title="FEMME on a phone" style={{ width: 390, height: 'min(844px, calc(100dvh - 32px))', border: '10px solid #1c0810', borderRadius: 48, boxSizing: 'content-box', maxHeight: 'calc(100dvh - 52px)', background: '#1c0810' }} />
      <div style={{ maxWidth: 300, fontSize: 18, lineHeight: 1.5 }}>
        <h1 style={{ fontSize: 32, lineHeight: 1.15, fontWeight: 600, margin: '0 0 12px' }}>FEMME on a phone</h1>
        <p style={{ margin: '0 0 16px' }}>This is the same website at the size of a phone. Sign in as you would on the full website.</p>
        <a href="/" style={{ display: 'inline-block', padding: '10px 0', color: 'inherit', fontWeight: 600, textUnderlineOffset: 4 }}>Open the full website</a>
      </div>
    </main>
  );
}
