# Local model adapter and AI spending cap (owner request, 2026-12-20)

Built at the owner's word ("Build and test", then "go ahead with Haiku and the spending cap"). Backend only, no key used, no paid model contacted. Nothing committed. No milestone, requirement or ADR status changed. This is a development and demonstration aid; it has **not** been safety-evaluated and no provider is for real women's data.

## Local model through Ollama (`FEMME_AI_PROVIDER=ollama`)
- `backend/src/modules/ai-platform/providers/ollama.provider.ts`; chosen in `ai-config.ts`. Settings: `FEMME_AI_MODEL` (a model Ollama has) and optional `FEMME_OLLAMA_URL`, which is **refused unless plain http to this machine** (127.0.0.1, localhost, ::1; no credentials), so health text cannot be sent elsewhere by a setting. Production still needs `FEMME_AI_ALLOW_PRODUCTION=yes`.
- Sends a 16,384-token context (Ollama's default would silently cut FEMME's prompt), asks reasoning models not to think aloud and strips any thinking block, fails closed on an error, an empty answer or a dead server.
- Tests: `ai-ollama.spec.ts` (5).

### Trial on the owner's machine (conversation-logging reader, 20 sentences, English, Hindi, Telugu, Kannada, romanised)
| Model | Read correctly | Speed |
|---|---|---|
| gemma4:12b | 17 of 20 | about 1 s each |
| qwen3.5:4b | 15 of 20 | about 0.9 s each |
| gemma4:26b, qwen3:30b | not run | stopped at the owner's word: 18.6 GB each on a 24 GB machine pushed memory to 23 GB of 24 |

Of gemma4:12b's three misses, two were a scoring artefact (plain "no entries" instead of JSON for non-health sentences, which is safe) and one was a Telugu reply wrapped in a code fence, which FEMME's strict parser rejects (so nothing is saved). Not yet tried: the full answer flow on a local model.

## Spending cap for the paid provider
- `ai-budget.ts`, wired in `ai-gateway.service.ts` and `ai-platform.module.ts`. Applies only to `FEMME_AI_PROVIDER=claude`. `FEMME_AI_BUDGET_USD` (default **3** if unset or invalid); prices from a built-in table for `claude-haiku-5-5`, `-sonnet-5-5`, `-opus-5-5`, `claude-fable-5-2` (override with `FEMME_AI_PRICE_INPUT_PER_MTOK` / `FEMME_AI_PRICE_OUTPUT_PER_MTOK`); an unknown model is charged at the dearest known price.
- Before each call the worst case (prompt at 2 characters per token, plus the whole output allowance) is set aside; a call that would pass the cap is refused as `AI_UNAVAILABLE`, so every flow falls back to her plain records, the breaker is not tripped, and the outcome shows as `BUDGET_REFUSED`. After the call the real cost from the reported tokens replaces the set-aside. A timed-out call is counted for its prompt.
- The total survives restarts in `.ai-budget.json` (git-ignored; numbers only, no content; no database change). Readable in the staff monitoring snapshot (`budget`: limit, spent, remaining, calls). One process at a time.
- Tests: `ai-budget.spec.ts` (7). Five safeguard removals (cap check, real-cost accounting, refusal, settle on success, persistence) were each caught.

## Checks
Unit 3012 of 3012 in 211 files; tsc clean; lint 11 (baseline); baselines re-pinned for the gated config change (`ollama.provider.ts` added to the gated files).
