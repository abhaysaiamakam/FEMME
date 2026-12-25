import { Injectable } from '@nestjs/common';

/**
 * Probes the Python intelligence service's public `/health` endpoint.
 * The service URL and token are never included in errors or responses.
 */
@Injectable()
export class IntelligenceHealth {
  async check(signal: AbortSignal): Promise<void> {
    const baseUrl = process.env.FEMME_INTELLIGENCE_URL;

    if (!baseUrl) {
      throw new Error('INTELLIGENCE_SERVICE_NOT_CONFIGURED');
    }

    let endpoint: URL;

    try {
      const base = new URL(baseUrl);

      if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) {
        throw new Error('invalid');
      }

      endpoint = new URL('/health', base);
    } catch {
      throw new Error('INTELLIGENCE_SERVICE_URL_INVALID');
    }

    const response = await fetch(endpoint, {
      method: 'GET',
      redirect: 'error',
      signal,
    });

    if (!response.ok) {
      throw new Error(`INTELLIGENCE_SERVICE_HTTP_${response.status}`);
    }

    const body = (await response.json()) as { status?: unknown };

    if (body?.status !== 'healthy') {
      throw new Error('INTELLIGENCE_SERVICE_NOT_HEALTHY');
    }
  }
}
