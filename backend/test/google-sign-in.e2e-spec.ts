import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';

import { PrismaService } from '../src/database/prisma/prisma.service.js';
import { GoogleTokenVerifier } from '../src/modules/authentication/google/google-token.verifier.js';
import { createTestApp } from './helpers/create-test-app.js';

const AUDIENCE = 'test-client.apps.googleusercontent.com';

describe('Sign in with Google (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const emails: string[] = [];
  const google = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });

  const address = (domain = 'gmail.com') => {
    const email = `g-${randomUUID()}@${domain}`;
    emails.push(email);
    return email;
  };

  const token = (claims: Record<string, unknown>, key = google.privateKey) => {
    const now = Math.floor(Date.now() / 1000);
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const body = `${part({ alg: 'RS256', kid: 'test' })}.${part({ iss: 'https://accounts.google.com', aud: AUDIENCE, iat: now, exp: now + 600, email_verified: true, ...claims })}`;
    return `${body}.${createSign('RSA-SHA256').update(body).sign(key, 'base64url')}`;
  };
  const signIn = (idToken: string) => request(app.getHttpServer()).post('/auth/google').send({ idToken });

  beforeAll(async () => {
    process.env.GOOGLE_CLIENT_ID = AUDIENCE;
    app = await createTestApp();
    prisma = app.get(PrismaService);
    // Google's published keys are replaced by the test's own; nothing leaves the machine.
    vi.spyOn(app.get(GoogleTokenVerifier) as unknown as { keys: () => Promise<object[]> }, 'keys').mockResolvedValue([
      { ...google.publicKey.export({ format: 'jwk' }), kid: 'test' },
    ]);
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({ where: { email: { in: emails } } });
    } finally {
      delete process.env.GOOGLE_CLIENT_ID;
      await app.close();
    }
  });

  it('tells the app which client ID to use', async () => {
    expect((await request(app.getHttpServer()).get('/auth/google/client').expect(200)).body).toEqual({ clientId: AUDIENCE });
  });

  it('creates an active account, then opens the same one again', async () => {
    const email = address();
    const first = await signIn(token({ email })).expect(200);
    expect(first.body.accessToken).toEqual(expect.any(String));
    expect(first.headers['set-cookie']?.[0]).toContain('femme_refresh=');
    const second = await signIn(token({ email })).expect(200);
    expect(second.body.user.id).toBe(first.body.user.id);
    await request(app.getHttpServer()).get('/onboarding/me').set('Authorization', `Bearer ${second.body.accessToken}`).expect(200);
  });

  it('refuses a token that is forged, for another app, expired, unverified or not Google’s to vouch for', async () => {
    const email = address();
    const past = Math.floor(Date.now() / 1000) - 3600;
    await signIn(token({ email }, stranger.privateKey)).expect(401);
    await signIn(token({ email, aud: 'someone-else' })).expect(401);
    await signIn(token({ email, iss: 'https://evil.example' })).expect(401);
    await signIn(token({ email, exp: past })).expect(401);
    await signIn(token({ email, email_verified: false })).expect(401);
    await signIn(token({ email: address('example.test') })).expect(401);
    await signIn('not-a-token-at-all-but-long-enough').expect(401);
    expect(await prisma.user.count({ where: { email: { in: emails.slice(-2) } } })).toBe(0);
  });

  it('drops the password of a registration nobody confirmed', async () => {
    const email = address();
    const password = `Pw-${randomUUID()}`;
    await request(app.getHttpServer()).post('/auth/register').send({ email, password }).expect(201);
    await signIn(token({ email })).expect(200);
    await request(app.getHttpServer()).post('/auth/login').send({ email, password }).expect(401);
  });

  it('gives a deactivated or locked account no session', async () => {
    const email = address();
    await signIn(token({ email })).expect(200);
    await prisma.user.update({ where: { email }, data: { lockedDownAt: new Date() } });
    expect((await signIn(token({ email })).expect(401)).body.error).toBe('PASSWORD_RESET_REQUIRED');
    await prisma.user.update({ where: { email }, data: { lockedDownAt: null, status: 'DEACTIVATED' } });
    await signIn(token({ email })).expect(401);
  });
});
