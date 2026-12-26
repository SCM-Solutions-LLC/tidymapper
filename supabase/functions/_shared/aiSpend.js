/* The site-wide ceiling on AI spending (migration ai_spend_cap).
 *
 * Before a model call, reserveSpend holds the most that request can cost. After
 * it, settle() replaces the hold with what was billed. A worker killed midway
 * leaves its hold in place, which errs toward spending less than the ceiling.
 *
 * The rates and holds below are what make the ceiling true. A change of MODEL,
 * MAX_TOKENS, MAX_IMAGES or MAX_ATTEMPTS in a function has to be matched here;
 * tests/ai-spend.test.mjs works the holds out again from the functions.
 */

import { sendSpendAlert } from './spendAlert.js';

/* USD per million tokens, claude-sonnet-5-5 (checked 2026-12-10). */
export const CLAUDE_RATES = { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 };
/* gemini-2.5-flash-image, per image returned plus its input (checked 2026-12-25). */
export const GEMINI_RENDER_USD = 0.041;

/* The most one request can cost, retry included. */
export const HOLD_USD = {
  'analyze-space': 0.5,
  'scan-space': 0.12,
  'render-after': GEMINI_RENDER_USD,
};
/* The most one analyze-space attempt can cost, charged when an attempt is
   abandoned at its deadline and nothing says what it used. */
export const ANALYZE_ATTEMPT_USD = 0.24;

export class SpendCapError extends Error {
  /** @param {'day'|'month'} scope @param {number} retryAfterSeconds */
  constructor(scope, retryAfterSeconds) {
    super('ai_budget');
    this.scope = scope;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** The 429 body js/api.js reads. @param {SpendCapError} e */
export function spendCapBody(e) {
  return { error: 'ai_budget', scope: e.scope, retryAfterSeconds: e.retryAfterSeconds };
}

/**
 * What a Messages API reply cost, or null when it does not say.
 * @param {any} usage
 * @returns {number|null}
 */
export function claudeCostUsd(usage) {
  const input = usage?.input_tokens;
  const output = usage?.output_tokens;
  if (!Number.isFinite(input) || !Number.isFinite(output)) return null;
  return (input * CLAUDE_RATES.input
    + (Number(usage.cache_creation_input_tokens) || 0) * CLAUDE_RATES.cacheWrite
    + (Number(usage.cache_read_input_tokens) || 0) * CLAUDE_RATES.cacheRead
    + output * CLAUDE_RATES.output) / 1e6;
}

/* Does not hold up the visitor's answer. Goes where feedback alerts go; that
   address stays in the function secrets, because this repository is public. @param {any} admin @param {SpendCapError} cap */
function alertOwner(admin, cap) {
  const { Deno, EdgeRuntime } = /** @type {any} */ (globalThis);
  const env = (/** @type {string} */ name) => Deno?.env.get(name);
  const sent = sendSpendAlert(admin, cap, {
    apiKey: env('RESEND_API_KEY'), to: env('FEEDBACK_ALERT_TO'),
  });
  EdgeRuntime?.waitUntil(sent);
}

/**
 * Hold a request's worst case against the ceiling. Throws SpendCapError when it
 * does not fit, and any other error when the check could not run: without it
 * there is no ceiling, so the caller must not go on to the model.
 *
 * @param {any} admin service-role Supabase client
 * @param {keyof typeof HOLD_USD} fn
 * @returns {Promise<{ add(usd: number): void, settle(): Promise<void> }>}
 */
export async function reserveSpend(admin, fn) {
  const { data, error } = await admin.rpc('reserve_ai_spend', { p_fn: fn, p_usd: HOLD_USD[fn] });
  if (error) throw error;
  if (data?.scope) {
    const cap = new SpendCapError(data.scope, Number(data.retry_after) || 0);
    alertOwner(admin, cap);
    throw cap;
  }
  if (!data?.id) throw new Error('reserve_ai_spend returned no id');
  let usd = 0;
  return {
    add(cost) { usd += cost; },
    // Never throws: the answer is ready, and an unsettled hold only overcounts.
    async settle() {
      try {
        const { error: settleError } = await admin.from('ai_spend')
          .update({ usd: Number(usd.toFixed(6)), settled: true }).eq('id', data.id);
        if (settleError) console.error('ai spend settle failed', settleError);
      } catch (e) {
        console.error('ai spend settle failed', e);
      }
    },
  };
}
