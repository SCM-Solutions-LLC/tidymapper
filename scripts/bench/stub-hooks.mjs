/* Module hooks for running supabase/functions/analyze-space/index.ts under Node
   without Supabase. Only the auth, rate-limit and refund modules are replaced:
   the prompt, the request body and the validator are the deployed code, byte
   for byte, which is the point of the benchmark. */
const STUBS = {
  'auth.ts': `export const adminClient = () => ({});
    export const getCaller = async () => ({ userId: null, ip: 'bench' });`,
  'ratelimit.ts': `export class RateLimitError extends Error {}
    export const checkAndLog = async () => {};`,
  'usageRefund.js': `export const refundUsage = async () => {};
    export const analyzeFailureRefundable = () => false;`,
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
