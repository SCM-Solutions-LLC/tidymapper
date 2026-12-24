// The reminder email and the run that sends whatever is due. Every outside
// call is passed in, so the Node suite drives the whole run with no network.
import { MINUTES, nextSend, reminderNotes, reminderParts, rhythmText } from './reminder.js';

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

/* The site's label-tape colour for the room a space is in (css/tokens.css), as
   hex because mail apps do not read oklch. Ink on each is over 7:1. */
const TAPE = { bedroom: '#8cc4f4', bath: '#7fdbcf', garage: '#f6977f', kitchen: '#f4cc64' };
const ROOM = { closet: 'bedroom', dresser: 'bedroom', bathroom: 'bath', linen: 'bath', garage: 'garage', workbench: 'garage' };
const tapeFor = (space) => TAPE[(Object.hasOwn(ROOM, space || '') && ROOM[space]) || 'kitchen'];

const SANS = "Archivo,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
const SERIF = "Literata,Georgia,'Times New Roman',serif";
const table = (attrs, rows) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" ${attrs}>${rows}</table>`;

/* Tables, inline styles and bgcolor: what Gmail, Outlook and Apple Mail all
   draw. It has to read with pictures off, so the only picture is the logo and
   the name is beside it as text. */
function emailHtml({ name, parts, tape, open, off, why }) {
  const heading = (t) => `<h2 style="margin:28px 0 12px;font:700 15px/1.4 ${SANS};color:#23201c">${t}</h2>`;
  const steps = parts.steps.map((s, i) => `<tr><td width="40" valign="top" style="padding:0 0 12px">`
    + table('width="28"', `<tr><td align="center" height="28" bgcolor="#a1e2c1" style="border-radius:14px;font:700 14px/28px ${SANS};color:#23201c">${i + 1}</td></tr>`)
    + `</td><td valign="top" style="padding:2px 0 12px;font:16px/1.5 ${SERIF};color:#23201c">${html(s)}</td></tr>`).join('');
  const zones = parts.zones.map((z) => `<tr><td style="padding:12px 0;border-top:1px solid #d8cfc0;font:16px/1.5 ${SERIF};color:#23201c">`
    + `<span style="display:inline-block;padding:3px 9px;border-radius:4px;background-color:${tape};font:700 13px/1.4 ${SANS};color:#23201c">${html(z.level)}</span>`
    + `<br>${html(z.zone)}</td></tr>`).join('');
  const card = `<tr><td bgcolor="${tape}" style="padding:26px 28px;border-radius:16px 16px 0 0">`
    + `<p style="margin:0 0 6px;font:700 14px/1.4 ${SANS};color:#23201c">Time for a ${MINUTES}-minute tidy</p>`
    + `<h1 style="margin:0;font:700 26px/1.25 ${SERIF};color:#23201c">${html(name)}</h1></td></tr>`
    + `<tr><td bgcolor="#fbf9f5" style="padding:24px 28px 30px;border-radius:0 0 16px 16px">`
    + `<p style="margin:0 0 20px;font:16px/1.5 ${SERIF};color:#23201c">${html(parts.intro)}</p>`
    + table('width="100%"', steps)
    + (zones ? heading('Where things go') + table('width="100%"', zones) : '')
    + table('style="margin-top:22px"', `<tr><td bgcolor="#00663a" style="border-radius:10px"><a href="${html(open)}" style="display:inline-block;padding:14px 24px;font:700 16px/1.2 ${SANS};color:#ffffff;text-decoration:none">Open your plan</a></td></tr>`)
    + '</td></tr>';
  const page = `<tr><td align="center" style="padding:28px 14px 36px">`
    + table('width="100%" style="max-width:560px"', `<tr><td style="padding:0 4px 18px">`
      + table('', `<tr><td><img src="${SITE}assets/apple-touch-icon.png" width="36" height="36" alt="" style="display:block;border-radius:8px"></td>`
        + `<td style="padding-left:10px;font:700 20px/1.2 ${SANS};color:#23201c">TidyMapper</td></tr>`)
      + '</td></tr>' + card
      + `<tr><td style="padding:20px 4px 0;font:13px/1.6 ${SANS};color:#23201c">${html(why)}<br><a href="${html(off)}" style="color:#23201c;text-decoration:underline">Stop these emails</a></td></tr>`)
    + '</td></tr>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${html(name)}</title></head>`
    + `<body style="margin:0;padding:0;background-color:#a1e2c1">${table('width="100%" bgcolor="#a1e2c1"', page)}</body></html>`;
}

/**
 * @param {{ space_id: string, token: string, every: string, day: number }} row
 * @param {{ name: string, space_type: string|null, plan: any }} space
 * @param {string} functionUrl  the space-reminder function, for one-click unsubscribe
 */
export function buildReminderEmail(row, space, functionUrl) {
  const map = space.plan && space.plan.map;
  const name = String(space.name || 'My space').replace(/\s+/g, ' ').trim();
  const open = `${SITE}?ref=tidy-email&space=${row.space_id}`;
  // A page with a button, not a link that acts: mail scanners open every link.
  const off = `${SITE}?reminder-off=${row.token}`;
  const why = `You asked for this on TidyMapper, ${rhythmText(row)}.`;
  return {
    from: FROM,
    // Says what it is: beside other mail, a space's name alone reads as nothing.
    subject: `Tidy reminder: ${name}`,
    text: `${reminderNotes(space.space_type, map)}\n\nOpen your plan: ${open}\n\n${why}\nStop these emails: ${off}\n`,
    html: emailHtml({ name, parts: reminderParts(space.space_type, map), tape: tapeFor(space.space_type), open, off, why }),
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
