// Turning a reminder email on for a saved space, and off from an email.
//
// Turning one on needs a session: the address it goes to is the account's own
// verified one, never one from the body, so nobody can sign up someone else.
// Turning one off needs only the token in the email, because the person
// reading it may be signed in nowhere. Turning it off inside the app is a
// plain delete under RLS (js/db.js).
import { preflight, json } from '../_shared/cors.ts';
import { readJsonObject } from '../_shared/body.js';
import { adminClient, getCaller } from '../_shared/auth.ts';
import { checkAndLog, RateLimitError } from '../_shared/ratelimit.ts';
import { firstSend, parseSchedule } from '../_shared/reminder.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PER_USER = 10;

Deno.serve(async (req) => {
  const pf = preflight(req);
  if (pf) return pf;
  if (req.method !== 'POST') return json(req, 405, { error: 'method_not_allowed' });
  const admin = adminClient();

  /* Not rate limited: a mail provider's one-click requests share addresses,
     and refusing one means mail someone asked to stop keeps coming. An
     unknown token answers the same as a known one. */
  const turnOff = async (token: string) => {
    if (!UUID_RE.test(token)) return json(req, 400, { error: 'bad_token' });
    const { error } = await admin.from('space_reminders').delete().eq('token', token);
    if (error) {
      console.error('reminder off failed', error);
      return json(req, 500, { error: 'internal' });
    }
    return json(req, 200, { ok: true });
  };

  // The List-Unsubscribe header's one-click POST: a form body, no JSON.
  const oneClick = new URL(req.url).searchParams.get('off');
  if (oneClick !== null) return turnOff(oneClick);

  const parsed = await readJsonObject(req);
  if (!parsed) return json(req, 400, { error: 'invalid_body' });
  const body = parsed as unknown as { action?: unknown; token?: unknown; spaceId?: unknown };
  if (body.action === 'off') return turnOff(String(body.token ?? ''));
  if (body.action !== 'set') return json(req, 400, { error: 'bad_action' });

  const spaceId = String(body.spaceId ?? '');
  const schedule = parseSchedule(parsed);
  if (!UUID_RE.test(spaceId) || !schedule) return json(req, 400, { error: 'bad_schedule' });

  const caller = await getCaller(req);
  if (!caller.userId) return json(req, 401, { error: 'sign_in' });
  try {
    await checkAndLog(admin, 'space-reminder', caller, { perHour: 30, perDay: 60, globalPerDay: 5000 });
  } catch (e) {
    if (e instanceof RateLimitError) {
      return json(req, 429, { error: 'rate_limited', retryAfterSeconds: e.retryAfterSeconds });
    }
    console.error('ratelimit check failed', e);
    return json(req, 500, { error: 'internal' });
  }

  const [space, others] = await Promise.all([
    admin.from('spaces').select('id').eq('id', spaceId).eq('user_id', caller.userId)
      .is('deleting_at', null).maybeSingle(),
    admin.from('space_reminders').select('space_id', { count: 'exact', head: true })
      .eq('user_id', caller.userId).neq('space_id', spaceId),
  ]);
  if (space.error || others.error) {
    console.error('reminder lookup failed', space.error ?? others.error);
    return json(req, 500, { error: 'internal' });
  }
  if (!space.data) return json(req, 404, { error: 'not_found' });
  // A few people with many reminders would spend the day's sending for all.
  if ((others.count ?? 0) >= MAX_PER_USER) return json(req, 409, { error: 'too_many' });

  const nextAt = firstSend(schedule, new Date()).toISOString();
  const { error } = await admin.from('space_reminders')
    .upsert({ space_id: spaceId, user_id: caller.userId, ...schedule, next_at: nextAt }, { onConflict: 'space_id' });
  if (error) {
    console.error('reminder save failed', error);
    return json(req, 500, { error: 'internal' });
  }
  return json(req, 200, { ok: true });
});
