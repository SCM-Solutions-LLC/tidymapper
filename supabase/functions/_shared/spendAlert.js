/* The email that tells the owner an AI spending ceiling was reached. Shared
 * with the Node test suite.
 *
 * Like feedbackAlert.js it is a convenience: it runs beside the visitor's
 * answer, never throws, and a failure is only logged. One email per ceiling per
 * day or month, because sign-in codes share the same Resend quota. */

const FROM = 'TidyMapper alerts <noreply@tidymapper.com>';

/** @param {string|number} n */
const dollars = (n) => `$${Number(n).toFixed(2).replace(/\.00$/, '')}`;

/**
 * @param {'day'|'month'} scope
 * @param {string|number} limit  the ceiling in dollars
 * @param {Date} back  when the ceiling resets
 */
export function buildSpendAlert(scope, limit, back) {
  const word = scope === 'day' ? 'daily' : 'monthly';
  const when = back.toLocaleString('en-US', {
    timeZone: 'America/New_York', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });
  return {
    subject: `TidyMapper: the ${word} AI limit of ${dollars(limit)} is used up`,
    text: [
      `Photo plans are paused until ${when} Eastern. Visitors still get a plan from their answers, and a note saying when photo plans are back.`,
      '',
      'If you are running ads, consider pausing them until then.',
      '',
      'To raise the limit now, run this in the Supabase SQL editor with your own amount:',
      `update public.ai_spend_limits set ${word}_usd = ${Math.max(1, Math.ceil(Number(limit) * 2))};`,
      '',
      'What was spent, call by call, is in the ai_spend table.',
    ].join('\n'),
  };
}

/**
 * @param {any} admin service-role Supabase client
 * @param {{ scope: 'day'|'month', retryAfterSeconds: number }} cap
 * @param {{ apiKey?: string, to?: string, now?: number, fetchFn?: typeof fetch }} deps
 * @returns {Promise<'sent'|'not_configured'|'already_sent'|'failed'>}
 */
export async function sendSpendAlert(admin, { scope, retryAfterSeconds }, { apiKey, to, now = Date.now(), fetchFn = fetch }) {
  if (!apiKey || !to) {
    console.warn('spend alert skipped: RESEND_API_KEY or FEEDBACK_ALERT_TO is not set');
    return 'not_configured';
  }
  const column = scope === 'day' ? 'day_alerted' : 'month_alerted';
  const today = new Date(now).toISOString().slice(0, 10);
  const since = scope === 'day' ? today : `${today.slice(0, 8)}01`;
  try {
    // One statement, so of several visitors turned away at once only one gets a row back.
    const { data, error } = await admin.from('ai_spend_limits').update({ [column]: since })
      .or(`${column}.is.null,${column}.lt.${since}`).select('daily_usd, monthly_usd');
    if (error) throw error;
    if (!data?.length) return 'already_sent';
    const limit = scope === 'day' ? data[0].daily_usd : data[0].monthly_usd;
    let status = 0;
    try {
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [to], ...buildSpendAlert(scope, limit, new Date(now + retryAfterSeconds * 1000)) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return 'sent';
      status = res.status;
    } catch { /* no answer from Resend: treated as unsent below */ }
    // The status only: the body can repeat the address back.
    console.error('spend alert not sent', status);
    // Let the next visitor who is turned away try again.
    await admin.from('ai_spend_limits').update({ [column]: null }).eq(column, since);
  } catch (e) {
    console.error('spend alert failed', e instanceof Error ? e.name : 'database');
  }
  return 'failed';
}
