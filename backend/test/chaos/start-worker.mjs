// Test-only launcher (M0.5 W2/W3): runs `extraction-worker.ts` in a separate
// Node process, transformed by Vite's module runner exactly as Vitest
// transforms the e2e suites (TypeScript, decorators and their metadata).
// The e2e test spawns it, then kills it with SIGKILL to simulate a crash.
import path from 'node:path';

import { createServer, createServerModuleRunner } from 'vite';

const root = path.resolve(import.meta.dirname, '../..');

const server = await createServer({
  configFile: false,
  root,
  logLevel: 'error',
  appType: 'custom',
  resolve: { tsconfigPaths: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});

const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });

try {
  await runner.import('/test/chaos/extraction-worker.ts');
} catch (error) {
  console.error(error);
  process.exit(1);
}
