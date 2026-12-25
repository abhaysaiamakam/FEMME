import { type INestApplication } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';

import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/configure-app.js';
import { RecordMarkersCheckInterceptor } from './record-markers-check.js';

export async function createTestApp(configure: (builder: TestingModuleBuilder) => TestingModuleBuilder = (builder) => builder): Promise<INestApplication> {
  const moduleFixture = await configure(
    Test.createTestingModule({
      imports: [AppModule],
    }),
  ).compile();

  const app = moduleFixture.createNestApplication();

  // Same validation, cookies, shutdown hooks and HTTP security as main.ts.
  configureApp(app);

  // TD-39 guard: every record in every response carries its markers.
  app.useGlobalInterceptors(new RecordMarkersCheckInterceptor());

  await app.init();

  return app;
}
