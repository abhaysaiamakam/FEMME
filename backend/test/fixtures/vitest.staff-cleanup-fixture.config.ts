import { join } from 'node:path';

import { defineConfig } from 'vitest/config';

/**
 * Runs only the deliberately failing staff-cleanup fixture (TD-58), with the
 * e2e setup (femme_test only). Used by test/staff-cleanup.e2e-spec.ts; never
 * part of the e2e or unit runs (its file ends in .fixture.ts).
 */
const root = join(import.meta.dirname, '../..');

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root,
    include: ['test/fixtures/staff-cleanup-failure.fixture.ts'],
    setupFiles: [join(root, 'test/e2e-setup.ts')],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
