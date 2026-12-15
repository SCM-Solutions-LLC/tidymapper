-- The analyze-space 502 is diagnosed and fixed (prompt now states the
-- shelfCount cap the schema enforces), and v12 no longer writes here.
-- Removing the temporary investigation table.
drop table if exists public.analysis_diagnostics;
