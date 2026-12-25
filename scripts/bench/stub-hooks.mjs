/* Module hooks for running supabase/functions/analyze-space/index.ts under Node
   without Supabase. Only the auth, rate-limit, refund and spending modules are replaced:
   the prompt, the request body and the validator are the deployed code, byte
   for byte, which is the point of the benchmark. */
const STUBS = {
  'auth.ts': `export const adminClient = () => ({});
    export const getCaller = async () => ({ userId: null, ip: 'bench' });`,
  'ratelimit.ts': `export class RateLimitError extends Error {}
    export const checkAndLog = async () => {};`,
  'usageRefund.js': `export const refundUsage = async () => {};
    export const analyzeFailureRefundable = () => false;`,
  // The bench has its own ledger, and no database to hold a budget in.
  'aiSpend.js': `export const HOLD_USD = {}; export const ANALYZE_ATTEMPT_USD = 0;
    export const claudeCostUsd = () => 0; export class SpendCapError extends Error {}
    export const spendCapBody = () => ({});
    export const reserveSpend = async () => ({ add() {}, settle: async () => {} });`,
};
export async function resolve(specifier, context, next) {
  for (const [name, src] of Object.entries(STUBS)) {
    if (specifier.endsWith(`/_shared/${name}`)) {
      return { url: 'data:text/javascript,' + encodeURIComponent(src), shortCircuit: true };
    }
  }
  if (specifier.startsWith('jsr:') || specifier.startsWith('npm:')) {
    return { url: 'data:text/javascript,export%20default%20{}', shortCircuit: true };
  }
  return next(specifier, context);
}
