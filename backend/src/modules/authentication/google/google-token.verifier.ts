import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createPublicKey, createVerify, type JsonWebKey } from 'node:crypto';

const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const SKEW_SECONDS = 60;

export const GOOGLE_REFUSED = 'Google sign-in didn’t work. Try again, or use your email.';

export interface GoogleIdentity {
  email: string;
}

export type GoogleKey = JsonWebKey & { kid?: string };

/**
 * Checks a Google ID token: RS256 signature against Google's published keys,
 * issuer, our own client ID as audience, and expiry. Only an address Google is
 * itself responsible for is accepted (a gmail.com address, or a Google
 * Workspace domain), so that it can stand for the same FEMME account (ADR-124).
 */
@Injectable()
export class GoogleTokenVerifier {
  private cache: { keys: GoogleKey[]; until: number } | null = null;

  constructor(private readonly config: ConfigService) {}

  get clientId(): string | undefined {
    return this.config.get<string>('GOOGLE_CLIENT_ID')?.trim() || undefined;
  }

  async verify(idToken: string): Promise<GoogleIdentity> {
    const audience = this.clientId;
    if (!audience) throw new ServiceUnavailableException('Google sign-in isn’t set up here.');
    const refused = () => new UnauthorizedException(GOOGLE_REFUSED);

    const parts = idToken.split('.');
    if (parts.length !== 3) throw refused();
    let header: Record<string, unknown>;
    let claims: Record<string, unknown>;
    try {
      header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    } catch {
      throw refused();
    }
    if (header?.alg !== 'RS256' || typeof header.kid !== 'string' || !claims) throw refused();

    const key = (await this.keys()).find((candidate) => candidate.kid === header.kid);
    if (!key) throw refused();
    const signed = createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`);
    if (!signed.verify(createPublicKey({ key, format: 'jwk' }), parts[2], 'base64url')) throw refused();

    const now = Date.now() / 1000;
    if (!ISSUERS.includes(claims.iss as string) || claims.aud !== audience) throw refused();
    if (typeof claims.exp !== 'number' || claims.exp < now - SKEW_SECONDS) throw refused();
    if (typeof claims.iat === 'number' && claims.iat > now + SKEW_SECONDS) throw refused();
    if (typeof claims.email !== 'string' || claims.email_verified !== true) throw refused();

    const email = claims.email.trim().toLowerCase();
    if (!email.endsWith('@gmail.com') && typeof claims.hd !== 'string') throw refused();
    return { email };
  }

  /** Google's public keys, kept for as long as Google says they may be. */
  protected async keys(): Promise<GoogleKey[]> {
    if (this.cache && this.cache.until > Date.now()) return this.cache.keys;
    try {
      const response = await fetch(CERTS_URL, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('keys unavailable');
      const { keys } = (await response.json()) as { keys: GoogleKey[] };
      const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1] ?? 300);
      this.cache = { keys, until: Date.now() + maxAge * 1000 };
      return keys;
    } catch {
      throw new ServiceUnavailableException('Google sign-in can’t be reached right now. Use your email.');
    }
  }
}
