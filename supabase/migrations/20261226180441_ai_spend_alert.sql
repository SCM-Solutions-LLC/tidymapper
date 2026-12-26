-- When the owner was last emailed about each AI spending ceiling, so a day (or
-- month) at the ceiling sends one email and not one per visitor. UTC, like the
-- ceilings. Read and written only by _shared/spendAlert.js; without these
-- columns the ceilings still hold and only the email is lost.
alter table public.ai_spend_limits
  add column day_alerted date,
  add column month_alerted date;
