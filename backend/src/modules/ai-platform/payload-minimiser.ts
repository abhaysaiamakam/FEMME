import type { AiMessage, AiRequest } from './ai-provider.js';

/**
 * Nothing that names her leaves FEMME (plan D6, SEC-051). Before any provider call the text is scanned: addresses, phone-like and
 * identity-number-like digit runs, links, FEMME identifiers and everything the caller says is hers (name, email, account id) are replaced
 * by neutral placeholders. A second pass then checks that none of the known identifiers is still present; if one is, the call is refused.
 * This is a safety net for free text, not a promise that a name written in a sentence is always recognised: that is why the prompt
 * the orchestrator builds (M13.2) never includes identifiers in the first place.
 */
export interface MinimisedRequest {
  request: AiRequest;
  redactions: number;
}

const PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/gi, '[email]'],
  [/\bhttps?:\/\/\S+/gi, '[link]'],
  [/\bc[a-z0-9]{24}\b/g, '[id]'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]'],
  // ten or more digits, allowing spaces, dashes, dots, brackets and a leading plus: phone and identity numbers
  [/(?<![\w])\+?\(?\d[\d\s().-]{8,}\d(?![\w])/g, '[number]'],
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function minimise(request: AiRequest, knownIdentifiers: readonly string[] = []): MinimisedRequest {
  const known = [...new Set(knownIdentifiers.map((value) => value.trim()).filter((value) => value.length >= 2))].sort((a, b) => b.length - a.length);
  let redactions = 0;
  const clean = (text: string): string => {
    let out = text;
    for (const identifier of known) {
      out = out.replace(new RegExp(escape(identifier), 'gi'), () => {
        redactions += 1;
        return '[name]';
      });
    }
    for (const [pattern, placeholder] of PATTERNS) {
      out = out.replace(pattern, () => {
        redactions += 1;
        return placeholder;
      });
    }
    return out;
  };
  const messages: AiMessage[] = request.messages.map((message) => ({ role: message.role, content: clean(message.content) }));
  const result: AiRequest = { requestId: request.requestId, system: clean(request.system), messages, maxOutputTokens: request.maxOutputTokens };
  // the second pass: refuse rather than send if a known identifier survived
  const everything = [result.system, ...messages.map((m) => m.content)].join('\n').toLowerCase();
  if (known.some((identifier) => everything.includes(identifier.toLowerCase()))) throw new IdentifierSurvivedError();
  return { request: result, redactions };
}

export class IdentifierSurvivedError extends Error {
  constructor() {
    super('An identifier survived minimisation');
    this.name = 'IdentifierSurvivedError';
  }
}
