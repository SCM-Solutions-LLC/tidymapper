-- Tidy-up reminder emails: one optional schedule per saved space.
--
-- Apply BEFORE the functions that use it deploy (they deploy on merge). Until
-- then turning a reminder on fails with a 500, which the dialog reports; the
-- calendar reminder does not touch any of this.
create table public.space_reminders (
  space_id uuid primary key references public.spaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  every text not null check (every in ('weekly', 'biweekly', 'monthly', 'quarterly')),
  day smallint not null check (day between 0 and 6),
  time text not null check (time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  tz text not null,
  next_at timestamptz not null,
  last_sent_at timestamptz,
  -- What an email's unsubscribe link carries. Names nothing else.
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
create index space_reminders_due_idx on public.space_reminders (next_at);
create index space_reminders_sent_idx on public.space_reminders (last_sent_at);
create index space_reminders_user_idx on public.space_reminders (user_id);

-- The owner can see and remove their own. Setting one goes through the
-- space-reminder function, which checks the space and works out next_at.
alter table public.space_reminders enable row level security;
create policy "own reminders select" on public.space_reminders for select
  using (user_id = (select auth.uid()));
create policy "own reminders delete" on public.space_reminders for delete
  using (user_id = (select auth.uid()));
revoke all on public.space_reminders from anon, authenticated;
grant select, delete on public.space_reminders to authenticated;
grant all on public.space_reminders to service_role;

-- The sender runs on a schedule and must answer to nobody else. Its key is
-- made here and stays in Vault: never in the repo, never copied by hand.
create extension if not exists pg_net;
select vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text, 'reminder_cron_key');

create function public.reminder_key_ok(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets
                 where name = 'reminder_cron_key' and decrypted_secret = p_key);
$$;
revoke all on function public.reminder_key_ok(text) from public, anon, authenticated;
grant execute on function public.reminder_key_ok(text) to service_role;

-- Nothing is called when nothing is due.
select cron.schedule('send-reminders', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://jwubrtaacveavbkosgtf.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-reminder-key', (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_cron_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
  where exists (select 1 from public.space_reminders where next_at <= now());
$$);
