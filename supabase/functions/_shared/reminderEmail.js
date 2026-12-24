// The reminder email and the run that sends whatever is due. Every outside
// call is passed in, so the Node suite drives the whole run with no network.
import { MINUTES, nextSend, reminderNotes, reminderTitle, rhythmText } from './reminder.js';

const FROM = 'TidyMapper <noreply@tidymapper.com>';
const SITE = 'https://tidymapper.com/';
const DAY_MS = 24 * 60 * 60 * 1000;

/* Sign-in codes leave through the same Resend account, which allows 100
   emails a day. Reminders stop well short of that, so a busy Sunday can never
   lock people out of signing in. What is over the line goes out later. */
export const MAX_REMINDERS_PER_DAY = 60;
// One run's share, so a run ends long before the next one starts.
const MAX_PER_RUN = 25;

const html = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * @param {{ space_id: string, token: string, every: string, day: number }} row
 * @param {{ name: string, space_type: string|null, plan: any }} space
 * @param {string} functionUrl  the space-reminder function, for one-click unsubscribe
 */
export function buildReminderEmail(row, space, functionUrl) {
  const notes = reminderNotes(space.space_type, space.plan && space.plan.map);
  const open = `${SITE}?ref=tidy-email&space=${row.space_id}`;
  // A page with a button, not a link that acts: mail scanners open every link.
  const off = `${SITE}?reminder-off=${row.token}`;
  const why = `You asked for this on TidyMapper, ${rhythmText(row)}.`;
  return {
    from: FROM,
    subject: reminderTitle(space.name),
    text: `${notes}\n\nOpen your plan: ${open}\n\n${why}\nStop these emails: ${off}\n`,
    html: `<div style="font:16px/1.55 Georgia,serif;color:#241f1c;max-width:520px;margin:0 auto;padding:24px">`
      + `<h1 style="font-size:22px;margin:0 0 16px">${html(space.name)}: ${MINUTES}-minute tidy</h1>`
      + `<p style="white-space:pre-line;margin:0 0 24px">${html(notes)}</p>`
      + `<p style="margin:0 0 28px"><a href="${html(open)}" style="background:#00663a;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">Open your plan</a></p>`
      + `<p style="font-size:13px;color:#665d57;margin:0">${html(why)} <a href="${html(off)}" style="color:#665d57">Stop these emails</a></p></div>`,
    headers: {
      'List-Unsubscribe': `<${functionUrl}?off=${row.token}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

export async function postToResend(email, { apiKey, idempotencyKey, fetchFn = fetch }) {
  const res = await fetchFn('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
      // A retry after a timeout must not become a second email.
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify(email),
    signal: AbortSignal.timeout(10_000),
  });
  // The status only: the body can repeat the address back.
  if (!res.ok) throw new Error(`resend_${res.status}`);
}

/**
 * Each row is claimed by moving next_at on before anything is sent, so two
 * overlapping runs cannot both send it. A failed send puts the row back and
 * the next run tries again, until it is a day late; then that one is skipped,
 * because a Sunday reminder on Tuesday is noise.
 *
 * @param {{
 *   sentSince: (iso: string) => Promise<number>,
 *   due: (nowIso: string, limit: number) => Promise<any[]>,
 *   move: (row: any, to: { next_at: string, last_sent_at: string|null }, from: string) => Promise<boolean>,
 *   load: (row: any) => Promise<{ email: string, space: any }|null>,
 *   send: (email: any, idempotencyKey: string) => Promise<void>,
 *   functionUrl: string,
 *   now?: Date,
 * }} deps
 */
export async function sendDueReminders({ sentSince, due, move, load, send, functionUrl, now = new Date() }) {
  const tally = { sent: 0, failed: 0, skipped: 0 };
  const left = MAX_REMINDERS_PER_DAY - await sentSince(new Date(now.getTime() - DAY_MS).toISOString());
  if (left <= 0) return { ...tally, capped: true };
  for (const row of await due(now.toISOString(), Math.min(left, MAX_PER_RUN))) {
    try {
      const was = { next_at: row.next_at, last_sent_at: row.last_sent_at };
      const next = nextSend(row, new Date(row.next_at), now).toISOString();
      const stale = now.getTime() - new Date(row.next_at).getTime() > DAY_MS;
      const target = stale ? null : await load(row);
      if (!target) {
        await move(row, { next_at: next, last_sent_at: row.last_sent_at }, row.next_at);
        tally.skipped++;
        continue;
      }
      if (!await move(row, { next_at: next, last_sent_at: now.toISOString() }, row.next_at)) continue;
      try {
        await send({ ...buildReminderEmail(row, target.space, functionUrl), to: [target.email] },
          `reminder/${row.space_id}/${new Date(row.next_at).getTime()}`);
        tally.sent++;
      } catch (e) {
        await move(row, was, next);
        throw e;
      }
    } catch (e) {
      tally.failed++;
      console.error('reminder failed', e instanceof Error ? e.message : 'unknown');
    }
  }
  return tally;
}
