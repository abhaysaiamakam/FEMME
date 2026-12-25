import { ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';

import { assertDemoRuntime, demoEnabled, DEMO_HEADER, DEMO_HEADER_VALUE } from './modules/demo/demo-mode.js';
import { NulRefusalGuard, NulRefusalPipe } from './security/nul-refusal.js';
import { applyHttpSecurity } from './security/http-security.js';

/**
 * Application-level HTTP setup shared by main.ts and the e2e test app, so
 * tests exercise exactly the production configuration.
 */
export function configureApp(app: INestApplication): INestApplication {
  applyHttpSecurity(app);

  // Demonstration mode (H0): refuses to run anywhere but a demonstration, test or scratch database in development or test, and says so on every response.
  assertDemoRuntime();
  app.use((_request: unknown, response: { setHeader(name: string, value: string): void }, next: () => void) => {
    if (demoEnabled()) response.setHeader(DEMO_HEADER, DEMO_HEADER_VALUE);
    next();
  });

  // A NUL character in anything a client sends is a 400, never a database error (TD-83). The guard covers what is parsed
  // before the route runs; the pipe covers multipart fields and file names, parsed later.
  app.useGlobalGuards(new NulRefusalGuard());
  app.useGlobalPipes(
    new NulRefusalPipe(),
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.use(cookieParser());
  app.enableShutdownHooks();

  return app;
}
