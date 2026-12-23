-- Site feedback: a note from any visitor, with or without a plan, sent through
-- submit-form as kind 'site'. It shares the feedback table with the questions
-- asked about a finished plan. `topic` is always set on a site note and always
-- null on plan feedback, so it is also what tells the two apart.
--
-- Additive and nullable. Apply BEFORE the submit-form that writes these is
-- deployed (it deploys on merge): until then site notes fail with a 500, which
-- the form reports to the visitor. Plan feedback is unaffected either way.
alter table public.feedback
  add column topic text,
  add column page text,
  add column reply_email text;
