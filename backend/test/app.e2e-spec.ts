
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { createTestApp } from './helpers/create-test-app.js';

describe('AppController (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET / should return the application greeting', async () => {
    await request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('FEMME API is running!');
  });
});
