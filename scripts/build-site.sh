#!/usr/bin/env bash
# Copies only what a visitor's browser reaches into a deploy-ready directory,
# leaving node_modules, tests, docs and migrations out of the Pages artifact.
# js/telemetry.js imports ../supabase/functions/_shared/telemetryEvents.js and
# js/photoScan.js and js/screens/wizard.js import scanSchema.js from the same
# folder, by those relative paths, so they are the files kept outside the
# top-level asset directories, and they keep the same path here.
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="${1:-_site}"
rm -rf "$OUT"
mkdir -p "$OUT"
cp -r *.html robots.txt sitemap.xml assets css data js media vendor "$OUT"/
mkdir -p "$OUT/supabase/functions/_shared"
cp supabase/functions/_shared/telemetryEvents.js supabase/functions/_shared/scanSchema.js supabase/functions/_shared/hazards.js "$OUT/supabase/functions/_shared/"
node scripts/inline-critical-css.mjs "$OUT"
