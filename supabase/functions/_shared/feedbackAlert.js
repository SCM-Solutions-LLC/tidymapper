// The email that tells the owner a site feedback note arrived. Shared with the
// Node test suite, like body.js.
//
// The row is the record and this is a convenience: it runs after the note is
// stored, never throws, and a failure is only logged. The visitor's answer
// never depends on it.
//
// Sign-in codes go out through the same Resend account. The form is open to
// anyone, so without a ceiling a flood of notes would spend the sending quota
// that people signing in depend on. Past the ceiling notes are still stored.
export const MAX_ALERTS_PER_DAY = 20;

const FROM = 'TidyMapper feedback <noreply@tidymapper.com>';

/**
 * @param {{ topic: string, comments: string, page: string|null, reply_email: string|null }} note
 * @param {number} notesToday  site notes in the last 24 hours, this one included
 */
export function buildFeedbackAlert(note, notesToday) {
  const lines = [
    note.comments,
    '',
    `Topic: ${note.topic}`,
    `Page: ${note.page || 'unknown'}`,
    note.reply_email
      ? `From: ${note.reply_email} (replying to this email writes to them)`
      : 'From: no email left',
  ];
  if (notesToday >= MAX_ALERTS_PER_DAY) {
    lines.push('', `This is alert ${MAX_ALERTS_PER_DAY} in 24 hours, so alerts pause here. Newer notes are in the feedback table in Supabase.`);
  }
  return {
    // The topic is the caller's text; a subject is one line.
    subject: `TidyMapper feedback: ${note.topic.replace(/\s+/g, ' ')}`,
    text: lines.join('\n'),
    ...(note.reply_email ? { reply_to: [note.reply_email] } : {}),
  };
}

/**
 * @param {Parameters<typeof buildFeedbackAlert>[0]} note
 * @param {{ apiKey?: string, to?: string, countToday: () => Promise<number>, fetchFn?: typeof fetch }} deps
 * @returns {Promise<'sent'|'not_configured'|'capped'|'failed'>}
 */
export async function sendFeedbackAlert(note, { apiKey, to, countToday, fetchFn = fetch }) {
  if (!apiKey || !to) {
    console.warn('feedback alert skipped: RESEND_API_KEY or FEEDBACK_ALERT_TO is not set');
    return 'not_configured';
  }
  try {
    const notesToday = await countToday();
    if (notesToday > MAX_ALERTS_PER_DAY) return 'capped';
    const res = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [to], ...buildFeedbackAlert(note, notesToday) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return 'sent';
    // The status only: the body can repeat the addresses back.
    console.error('feedback alert refused', res.status);
  } catch (e) {
    console.error('feedback alert failed', e instanceof Error ? e.name : 'unknown');
  }
  return 'failed';
}
