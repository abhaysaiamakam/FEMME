import test from 'node:test';
import assert from 'node:assert/strict';

test('light first, then what she chose, and it is kept', async () => {
  const kept = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) } });
  const { theme, flipTheme, setTheme, onTheme, readTheme } = await import('./theme.js');
  let told = 0; const stop = onTheme(() => { told += 1; });
  assert.equal(theme(), 'light');
  flipTheme(); assert.equal(theme(), 'dark'); assert.equal(readTheme(), 'dark');
  setTheme('anything else'); assert.equal(theme(), 'light');
  stop(); flipTheme(); assert.equal(told, 2);
});

test('it still changes when nothing can be kept', async () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
  const { theme, setTheme, readTheme } = await import('./theme.js?blocked');
  assert.equal(theme(), 'light'); setTheme('dark'); assert.equal(theme(), 'dark'); assert.equal(readTheme(), 'light');
});

test('the welcome is always dark, and what she chose comes back inside', async () => {
  const kept = new Map(), page = { documentElement: { dataset: {} } };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) } });
  globalThis.document = page;
  try {
    const { theme, setTheme, onWelcome, onTheme } = await import('./theme.js?welcome'), look = () => page.documentElement.dataset.theme;
    let told = 0; onTheme(() => { told += 1; });
    assert.equal(look(), 'dark'); assert.equal(theme(), 'dark');
    onWelcome(false); assert.equal(look(), 'light'); assert.equal(theme(), 'light'); assert.equal(told, 1);
    onWelcome(true); assert.equal(look(), 'dark'); onWelcome(false); assert.equal(look(), 'light');
    assert.equal((await import('./theme.js?again')).theme(), 'light', 'inside, the next visit starts light');
    setTheme('dark'); onWelcome(true); onWelcome(false); assert.equal(look(), 'dark', 'her own choice is kept');
  } finally { delete globalThis.document; }
});
