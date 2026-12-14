# Model A/B benchmark (manual, opt-in)

Compares `claude-sonnet-5-5` (production) with `claude-haiku-5-5` on the
controlled pantry fixtures C01-C03 (`tests/fixtures/photo-sensitivity/`),
using the acceptance rubric in `tests/qa/real-photo/README.md` (PR #287).
Never part of CI. Nothing here deploys or changes the production model.

How it stays controlled: `model-ab.mjs` imports the real
`supabase/functions/analyze-space/index.ts` under Node (auth, rate limit and
refund are stubbed in `stub-hooks.mjs`) and builds the request with the app's
own `analysisContextForPhotos()`. So the prompt, request body and validator
are the deployed code. The fetch to the API is intercepted to swap the model.
The one other difference: Haiku 5.5 rejects `thinking: between_tools`, so its
arm sends `thinking: disabled` at the same `medium` effort.

Run control: at most 6 upstream calls, one per case and model; the
function's own retries are refused and recorded; each call must fit the $1 cap
at its worst case (all input at cache-write price plus full max_tokens); any
non-200, refusal, truncation, wrong served model or cost above worst case stops
the run.

```
node scripts/bench/model-ab.mjs                          # dry run, sends nothing
ANTHROPIC_API_KEY=... node scripts/bench/model-ab.mjs --live --out=bench-results/run1
CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/bench/viewer-check.mjs bench-results/run1
node scripts/bench/score.mjs bench-results/run1 bench-results/run1/judgments.json
```

`truth.json` was labelled from the images before any benchmark output
existed. Recall is automatic; precision needs a reviewer verdict for every
claim (`judgments.json`), and stays BLOCKED until each one has one.

These are AI-generated controlled images with no visible hazards, so hazard
recall is N/A here. Passing them says nothing about real-household safety
(P01-P03 in the acceptance README).
