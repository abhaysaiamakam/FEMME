import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'FEMME' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        {/* before the first picture, so a dark theme never flashes light, nor the dark welcome */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('femme-theme')==='dark'||localStorage.getItem('femme-inside')!=='1')document.documentElement.dataset.theme='dark';var z=localStorage.getItem('femme-size');if(z)document.documentElement.dataset.size=z;if(localStorage.getItem('femme-calm')==='1')document.documentElement.dataset.calm='1'}catch(e){}" }} />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anek+Latin:wght@400;500;600&display=swap" />
      </head>
      <body>{children}</body>
    </html>
  );
}
