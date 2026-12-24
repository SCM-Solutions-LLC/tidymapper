#!/usr/bin/env bash
# Copies only what a visitor's browser reaches into a deploy-ready directory,
# leaving node_modules, tests, docs and migrations out of the Pages artifact.
# js/telemetry.js, js/reminder.js, js/photoScan.js and js/screens/wizard.js
# import from supabase/functions/_shared by relative path, so those files are
# the ones kept outside the top-level asset directories, at the same path here.
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="${1:-_site}"
rm -rf "$OUT"
mkdir -p "$OUT"
cp -r *.html robots.txt sitemap.xml assets css data js media vendor "$OUT"/
mkdir -p "$OUT/supabase/functions/_shared"
cp supabase/functions/_shared/telemetryEvents.js supabase/functions/_shared/scanSchema.js supabase/functions/_shared/hazards.js supabase/functions/_shared/reminder.js "$OUT/supabase/functions/_shared/"
node scripts/inline-critical-css.mjs "$OUT"
