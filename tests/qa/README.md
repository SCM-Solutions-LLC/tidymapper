# Automated QA pass

Replaces the paid human run of the QA plan
(`TidyMaps-QA-test-plan-v3.xlsx`, project files `fiverr/`). Not in CI: about
360 browser runs, and its job is a results log, not a merge gate.

```
python3 -I scripts/qa/extract-space-cases.py <path to the plan .xlsx>   # only when the plan changes
CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test -c tests/qa/playwright.qa.config.mjs
node scripts/qa/summarize.mjs > /tmp/qa-results.md
```

- `spaces.spec.mjs` walks all 60 rows of the plan's *Space test cases* tab,
  reading the expected wording from `space-cases.json` (extracted from the
  workbook). For SC-FRG-01, the extractor updates the old five-zone expectation
  to include the door shelves and list the top freezer first, as required by
  `tests/ticked-picks.test.mjs`. `site.spec.mjs` covers the *Test cases*
  rows a browser can judge alone.
- `editor.spec.mjs` walks the front-on editor ("Arrange your shelves") in all
  37 setups: add a thing, its size, a heavy thing aimed high, a bin and its
  label, a shelf from above, save, 3D and back, reopen. 111 runs, about 6
  minutes; run it alone with `editor.spec` at the end of the command.
- Three projects: phone 390x844 (touch), iPad 820x1180 (touch), desktop
  1440x900. Each run is a fresh context, so Step 5 starts at 2 adults, 0 kids,
  no chips.
- Nothing reaches Supabase. Photo cases answer `analyze-space` with the
  built-in plan for that setup after 2.5s, so they test the photo path's
  screens (loading copy, badges, 3D) but not the model's reading of a photo.
  No analysis limit is spent and no telemetry row is written.
- Findings go to `qa-results/qa-log.jsonl`; a finding starting `plan
  wording:` means the app is right and the plan's expected text is not.
  3D first-view screenshots land in `qa-results/shots/`.
