import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

import { configureApp } from './configure-app.js';
import { JsonLogger } from './observability/json-logger.js';
import { resolveListenHost } from './security/http-security.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
    // Structured JSON logs (redacted) from the first bootstrap message on.
    logger: new JsonLogger(),
  });

  configureApp(app);

  await app.listen(process.env.PORT ?? 4000, resolveListenHost());
}
await bootstrap();
