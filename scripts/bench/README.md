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
non-200 (including function status), retry request, refusal, truncation, wrong served model or cost above worst case stops
the run.

```
node scripts/bench/model-ab.mjs                          # dry run, sends nothing
ANTHROPIC_API_KEY=... node scripts/bench/model-ab.mjs --live --approval-id=OWNER_APPROVED_ID --out=bench-results/run-new
CHROMIUM_PATH=/opt/pw-browsers/chromium node scripts/bench/viewer-check.mjs bench-results/run1
node scripts/bench/score.mjs bench-results/run1 bench-results/run1/judgments.json
```

`truth.json` was labelled from the images before any benchmark output
existed. Regex recall is provisional. Strict raw-model recall and precision stay BLOCKED
until each observed claim has a reviewer verdict and the case has a semantic
inventory review. In `judgments.json`, under each case-model key, add:

```json
{"__semantic":{"complete":true,"reviewer":"Reviewer name","recognizedGroupIds":["paper-towels"],"unsupportedGroupIds":["invented-basket"]}}
```

The IDs above are examples, not a completed judgment. Use truth group IDs for
recognized required/optional groups; assign one stable ID per distinct
unsupported claim group (not one per mention). Confirm synonyms, combined
claims, ambiguous observations and negative statements manually. Forbidden
patterns are review candidates, never additional automatic false positives.
Review all claim text including summary/problems/existingLede. Compare the
raw output with the separately validated plan and fresh offline 3D replay;
never report a repaired plan as the model's unassisted output. Retain old
scores and judgments before rescoring. The strict score is not itself a
release gate: separately assess safety, geometry and paired-case checks.

Live approval IDs are single-use in one checkout, and live output directories
must be fresh. The ledger reserves worst-case estimated cost before each
call, retains it on transport failure, and stops on unexpected function
failure or retry request. Use one shared checkout and one operator per
approval; separate clones or invented IDs cannot be coordinated by a local
marker. The cost estimate is not an invoice or a provider-enforced cap.
No further live run is authorized by an earlier approval. For adaptive
thinking, first verify the provider-supported settings and pricing, then
obtain new approval for the full case/model/repetition matrix. Do not run a
second thread concurrently.

These are AI-generated controlled images with no visible hazards, so hazard
recall is N/A here. Passing them says nothing about real-household safety
(P01-P03 in the acceptance README).
