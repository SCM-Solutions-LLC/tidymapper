// Sends the reminder emails that are due. Called by pg_cron every 15 minutes
// when a row is due, and by nobody else: the caller must hold the key the
// migration put in Vault. The run itself is _shared/reminderEmail.js.
import { adminClient } from '../_shared/auth.ts';
import { postToResend, sendDueReminders } from '../_shared/reminderEmail.js';

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  const key = req.headers.get('x-reminder-key');
  if (!key) return reply(401, { error: 'unauthorized' });
  const admin = adminClient();
  const { data: allowed, error: keyError } = await admin.rpc('reminder_key_ok', { p_key: key });
  if (keyError) {
    console.error('reminder key check failed', keyError);
    return reply(500, { error: 'internal' });
  }
  if (allowed !== true) return reply(401, { error: 'unauthorized' });

  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) {
    console.error('reminders not sent: RESEND_API_KEY is not set');
    return reply(500, { error: 'not_configured' });
  }

  try {
    const tally = await sendDueReminders({
      functionUrl: `${Deno.env.get('SUPABASE_URL')}/functions/v1/space-reminder`,
      sentSince: async (iso: string) => {
        const { count, error } = await admin.from('space_reminders')
          .select('space_id', { count: 'exact', head: true }).gte('last_sent_at', iso);
        // Unknown is not zero: without the count there is no ceiling.
        if (error || count === null) throw error ?? new Error('no_count');
        return count;
      },
      due: async (nowIso: string, limit: number) => {
        const { data, error } = await admin.from('space_reminders').select('*')
          .lte('next_at', nowIso).order('next_at').limit(limit);
        if (error) throw error;
        return data ?? [];
      },
      // Only if next_at is still what this run read.
      move: async (row, to, from) => {
        const { data, error } = await admin.from('space_reminders').update(to)
          .eq('space_id', row.space_id).eq('next_at', from).select('space_id');
        if (error) throw error;
        return (data ?? []).length === 1;
      },
      load: async (row) => {
        // The goals alone: the rest of prefs is about the household.
        const { data: space, error } = await admin.from('spaces').select('name,space_type,plan,goals:prefs->answers->goals')
          .eq('id', row.space_id).is('deleting_at', null).maybeSingle();
        if (error) throw error;
        if (!space) return null;
        const { data, error: userError } = await admin.auth.admin.getUserById(row.user_id);
        if (userError) throw userError;
        return data.user?.email ? { email: data.user.email, space } : null;
      },
      send: (email, idempotencyKey) => postToResend(email, { apiKey, idempotencyKey }),
    });
    return reply(200, tally);
  } catch (e) {
    console.error('reminder run failed', e);
    return reply(500, { error: 'internal' });
  }
});
