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
