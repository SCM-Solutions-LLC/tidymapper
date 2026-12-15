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

## Round 2: the photo read (scan-space), 2026-12-15

`scan-ab.mjs` runs the deployed `scan-space/index.ts` the same way: Sonnet 5.5
exactly as production sends it (thinking `between_tools`, effort `low`,
`max_tokens` 3000) against Haiku 5.5 with adaptive thinking at the same effort
(`max_tokens` 8000, because thinking spends from the same allowance). Cases:
R01 (two private photos of one real walk-in pantry, sent together, kept out of
this public repo), C01 and C03; two repetitions each, 12 calls.

```
node scripts/bench/scan-ab.mjs --r01-dir=DIR                       # dry run
ANTHROPIC_API_KEY=... node scripts/bench/scan-ab.mjs --r01-dir=DIR --live \
  --approval-id=ID --ledger-dir=SHARED_DIR --out=DIR
node scripts/bench/scan-score.mjs RUN_DIR JUDGMENTS.json --r01-truth=FILE
```

Spend control is shared across threads: `--ledger-dir` is a folder every
session of the project sees, the approval id is claimed there with an
exclusive create, and an existing ledger refuses a second run. Each call's
worst case is reserved and written before it is sent.

`scan-truth.json` (C01, C03; item groups copied from `truth.json`) and the
private R01 truth (sha256 `556f6add...`) were frozen before any call.
`scan-score.mjs` scores the raw model answer and, separately, that answer
replayed through today's `normalizeScan`, from a semantic review that maps
claims to truth groups; regex recall is printed beside it, never used to
accept. The review is a single AI reviewer's; a human second review is owed.

Since PR 294 the scoring lives in `scanScoreLib.mjs` and is stricter:
each raw claim has its own id (`name@wall/shelf`, `#n` when one repeats), a
review may cite a bare name only when it is unique, every raw claim needs
exactly one verdict (`supported`, `fp`, `duplicate`, `ambiguous`; via
`verdicts`, the older `fp`/`duplicates`/`supported` lists, or a citation in
`recognized`), and a run with an unjudged claim reports precision as
BLOCKED with a labelled provisional figure. The validated stage follows each
raw claim through the normalizer's merges (`seenAs`), and billed and
uncached cost are printed side by side. Rescoring round 2 with it (no calls)
left recall unchanged and blocked every run's strict precision: 2 to 11
claims per run had no verdict, and one claim had two.
