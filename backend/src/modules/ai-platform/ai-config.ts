import { ClaudeProvider } from './providers/claude.provider.js';
import { DisabledProvider } from './providers/disabled.provider.js';
import { FakeProvider } from './providers/fake.provider.js';
import { OllamaProvider, loopbackUrl } from './providers/ollama.provider.js';
import type { AiProvider } from './ai-provider.js';

/**
 * Chooses the provider from the environment (plan D1, D12). The default is **disabled**. Nothing here ever writes or logs a key.
 *   FEMME_AI_PROVIDER = disabled | fake | claude | ollama   (anything else is disabled)
 *   FEMME_AI_API_KEY, FEMME_AI_MODEL                     (claude needs both, else disabled)
 *   FEMME_AI_MODEL, FEMME_OLLAMA_URL                     (ollama: a model on this machine; the URL must be loopback http, default http://127.0.0.1:11434)
 * In production mode only an explicit FEMME_AI_ALLOW_PRODUCTION=yes lets any provider run, and the fake provider never runs there.
 */
export function resolveProvider(env: NodeJS.ProcessEnv = process.env, fetcher?: typeof fetch): { provider: AiProvider; reason: string } {
  const disabled = (reason: string) => ({ provider: new DisabledProvider(), reason });
  const wanted = (env.FEMME_AI_PROVIDER ?? 'disabled').trim().toLowerCase();
  if (wanted === 'disabled' || wanted === '') return disabled('NOT_CONFIGURED');
  const production = env.NODE_ENV === 'production';
  if (production && env.FEMME_AI_ALLOW_PRODUCTION !== 'yes') return disabled('PRODUCTION_NOT_ALLOWED');
  if (wanted === 'fake') return production ? disabled('FAKE_NOT_ALLOWED_IN_PRODUCTION') : { provider: new FakeProvider(), reason: 'FAKE' };
  if (wanted === 'claude') {
    const key = env.FEMME_AI_API_KEY?.trim();
    const model = env.FEMME_AI_MODEL?.trim();
    if (!key || !model) return disabled('CLAUDE_NOT_FULLY_CONFIGURED');
    return { provider: new ClaudeProvider(key, model, fetcher), reason: 'CLAUDE' };
  }
  if (wanted === 'ollama') {
    const model = env.FEMME_AI_MODEL?.trim();
    const url = loopbackUrl(env.FEMME_OLLAMA_URL);
    if (!model) return disabled('OLLAMA_NOT_FULLY_CONFIGURED');
    if (!url) return disabled('OLLAMA_URL_NOT_LOCAL');
    return { provider: new OllamaProvider(url, model, fetcher), reason: 'OLLAMA' };
  }
  return disabled('UNKNOWN_PROVIDER');
}
