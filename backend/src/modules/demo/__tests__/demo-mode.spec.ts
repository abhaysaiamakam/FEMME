import { describe, expect, it } from 'vitest';

import { assertDemoDatabase, assertDemoRuntime, demoEnabled } from '../demo-mode.js';

describe('demonstration mode (H0 D1)', () => {
  it.each(['femme_demo', 'femme_test', 'femme_scratch', 'femme_demo_2', 'femme_demo_ab12cd34', 'femme_test_x'])('accepts the database %s', (name) => expect(assertDemoDatabase(`postgresql://u:p@h:5434/${name}`)).toBe(name));
  it.each(['femme', 'femme_prod', 'femme_production', 'femme_demo_evil_x', 'femme_democracy', 'postgres', 'FEMME_DEMO', 'femme-demo', 'femme_demo%20x', ''])('refuses the database "%s"', (name) => expect(() => assertDemoDatabase(`postgresql://u:p@h:5433/${name}`)).toThrow('DEMO_REFUSED'));
  it('refuses a missing or unreadable address without echoing it', () => {
    expect(() => assertDemoDatabase(undefined)).toThrow('no database is configured');
    expect(() => assertDemoDatabase('postgresql://user:hunter2@')).toThrow('DEMO_REFUSED');
    try { assertDemoDatabase('not a url hunter2'); } catch (error) { expect(String(error)).not.toContain('hunter2'); }
  });
  it('is on only for the exact value "on"', () => {
    expect(demoEnabled({ FEMME_DEMO: 'on' })).toBe(true);
    for (const value of ['ON', 'true', '1', 'yes', '', undefined]) expect(demoEnabled({ FEMME_DEMO: value })).toBe(false);
  });
  it('refuses any environment but development and test, and does nothing when off', () => {
    const database = 'postgresql://u:p@h:5434/femme_demo';
    for (const nodeEnv of ['production', 'staging', undefined]) expect(() => assertDemoRuntime({ FEMME_DEMO: 'on', NODE_ENV: nodeEnv, DATABASE_URL: database })).toThrow('DEMO_REFUSED');
    for (const nodeEnv of ['development', 'test']) expect(() => assertDemoRuntime({ FEMME_DEMO: 'on', NODE_ENV: nodeEnv, DATABASE_URL: database })).not.toThrow();
    for (const url of ['postgresql://u:p@h:5433/femme', undefined, 'postgresql://u:p@h:5434/femme_staging']) expect(() => assertDemoRuntime({ FEMME_DEMO: 'on', NODE_ENV: 'development', DATABASE_URL: url })).toThrow('DEMO_REFUSED');
    expect(() => assertDemoRuntime({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://u:p@h:5433/femme' })).not.toThrow();
  });
});
