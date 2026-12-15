-- Temporary diagnostics for the analyze-space 502 investigation.
-- The edge function's console.error output is not reachable through the
-- management API, so failures are recorded here instead. Safe to drop once
-- the root cause is fixed.
create table if not exists public.analysis_diagnostics (
  id          bigint generated always as identity primary key,
  request_id  uuid,
  stage       text,
  error       text,
  detail      text,
  attempt     integer,
  elapsed_ms  integer,
  created_at  timestamptz not null default now()
);

-- No policies are defined, so RLS denies every anon/authenticated request.
-- Only the service role (which bypasses RLS) can write or read.
alter table public.analysis_diagnostics enable row level security;
