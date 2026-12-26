// Whether the laptop offers a newer phone app than this one. An answer that is not exactly as expected offers nothing.
export function newer(mine, got) {
  if (!got || !Number.isInteger(got.code) || got.code <= mine || typeof got.name !== 'string' || !/^\d+(\.\d+){0,3}$/.test(got.name) || !/^[0-9a-f]{64}$/.test(got.sha256 ?? '')) return null;
  return { code: got.code, name: got.name, sha256: got.sha256, about: typeof got.about === 'string' ? got.about.slice(0, 160) : '', size: got.bytes > 0 ? `${Math.max(1, Math.round(got.bytes / 1e6))} MB` : '' };
}
const KEY = 'femme-update-later', DAY = 864e5;
/** "Later" keeps quiet about that version for a day; a newer one may still ask. */
export const putOff = (code, now) => { try { localStorage.setItem(KEY, `${code}:${now}`); } catch { /* asked again next time */ } };
export const isPutOff = (code, now) => { try { const [c, at] = (localStorage.getItem(KEY) ?? '').split(':').map(Number); return c === code && now - at >= 0 && now - at < DAY; } catch { return false; } };
