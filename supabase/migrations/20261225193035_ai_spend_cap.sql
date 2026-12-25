-- One ceiling on what the AI calls can cost, over every caller, signed in or
-- not. check_and_log_usage limits what one person can do; nothing limited what
-- everyone together could spend.
--
-- Apply BEFORE the functions that use it deploy (they deploy on merge): they
-- refuse to call a model when this check cannot run.
--
-- To change the amounts, no deploy needed:
--   update public.ai_spend_limits set daily_usd = 5, monthly_usd = 30;
create table public.ai_spend_limits (
  only_row boolean primary key default true check (only_row),
  daily_usd numeric(10, 2) not null check (daily_usd >= 0),
  monthly_usd numeric(10, 2) not null check (monthly_usd >= 0)
);
insert into public.ai_spend_limits (daily_usd, monthly_usd) values (5, 30);

-- Its own table, not a column on usage_events: a refund there deletes the row,
-- and a call that failed for the visitor can still have been billed.
create table public.ai_spend (
  id bigint generated always as identity primary key,
  fn text not null,
  -- The most the call can cost until it is settled, then what it did cost.
  usd numeric(10, 6) not null check (usd >= 0),
  settled boolean not null default false,
  created_at timestamptz not null default now()
);
create index ai_spend_created_idx on public.ai_spend (created_at);

-- Service role only: RLS on with no policies.
alter table public.ai_spend_limits enable row level security;
alter table public.ai_spend enable row level security;
revoke all on public.ai_spend_limits, public.ai_spend from anon, authenticated;
grant all on public.ai_spend_limits, public.ai_spend to service_role;

-- Holds p_usd against both ceilings, or says which one is in the way. The hold
-- is the call's worst case, so calls already running cannot push the total over.
-- Days and months are UTC, like the providers' own billing.
create function public.reserve_ai_spend(p_fn text, p_usd numeric) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  limits public.ai_spend_limits%rowtype;
  day_start timestamptz;
  month_start timestamptz;
  day_usd numeric;
  month_usd numeric;
  new_id bigint;
begin
  if p_fn is null or p_usd is null or p_usd <= 0 then
    raise exception 'invalid spend arguments';
  end if;

  -- One lock for every endpoint: they share the ceilings. Taken before the
  -- clock is read, so a wait across midnight counts in the right day.
  perform pg_advisory_xact_lock(hashtextextended('tidymap-ai-spend', 0));
  day_start := date_trunc('day', clock_timestamp(), 'UTC');
  month_start := date_trunc('month', clock_timestamp(), 'UTC');

  select * into limits from public.ai_spend_limits;
  if not found then raise exception 'ai_spend_limits is empty'; end if;

  select coalesce(sum(usd) filter (where created_at >= day_start), 0), coalesce(sum(usd), 0)
  into day_usd, month_usd
  from public.ai_spend
  where created_at >= month_start;

  if month_usd + p_usd > limits.monthly_usd then
    return jsonb_build_object('scope', 'month', 'retry_after', ceil(extract(epoch from
      (month_start at time zone 'UTC' + interval '1 month') at time zone 'UTC' - clock_timestamp())));
  end if;
  if day_usd + p_usd > limits.daily_usd then
    return jsonb_build_object('scope', 'day', 'retry_after', ceil(extract(epoch from
      day_start + interval '24 hours' - clock_timestamp())));
  end if;

  insert into public.ai_spend (fn, usd, created_at) values (p_fn, p_usd, clock_timestamp())
  returning id into new_id;
  return jsonb_build_object('id', new_id);
end;
$$;
revoke all on function public.reserve_ai_spend(text, numeric) from public, anon, authenticated;
grant execute on function public.reserve_ai_spend(text, numeric) to service_role;

-- Kept a year for looking back at costs. No row says who made the call.
select cron.schedule('purge-old-ai-spend', '35 3 * * *',
  $$delete from public.ai_spend where created_at < now() - interval '400 days';$$);
