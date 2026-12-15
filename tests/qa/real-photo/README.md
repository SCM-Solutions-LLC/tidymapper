# Live photo acceptance (manual, opt-in release gate)

This complements, not replaces, [offline QA](../README.md). It tests a fresh
model's reading of pixels and the plan a person actually gets. Never run as
part of CI, a scheduled canary, or the default Playwright configuration.
There is deliberately no network-running script in this directory.

## Why this exists

- `spaces.spec.mjs` runs 60 workbook cases across three viewports with
  Supabase intercepted; all photo responses use a demo scenario.
- `../../e2e/friend-pantry.spec.mjs` and `../../friend-pantry.test.mjs` pin the
  Dec 12 fix ([78b31c70](https://github.com/SCM-Solutions-LLC/tidymapper/commit/78b31c70ec91eefc46518651774bdcf89a047de4)):
  title/chip agreement, category placement, safe relocation of spotted
  chemicals/sharps, and no hazard on an overhead rack. They do not verify that
  the model recognizes those hazards in pixels. The E2E photo is the cabinet,
  not the friend's pantry; do not treat the mocked FRIEND_PLAN as truth about it.
- `../../photo-tailoring.test.mjs` replays Dec 11 messy/tidy/crop responses.
  Use the images again for **fresh** inference, never their old response JSON
  as the expected answer. The daily model-path canary tests availability,
  not semantic accuracy. Existing UI, schema, rendering and placement unit
  tests remain responsible for their own assertions.

## Approval, cost and run control

Get explicit owner approval for target environment, case IDs, maximum
submissions and budget before clicking Build my plan. Prefer a dedicated
test project/account with the same deployed model/prompt; production requires
explicit production approval. First tranche: C01–C03 (3 submissions).
Second tranche: P01–P03 (3 submissions), only after actual photographs are
available and separately authorized. C04 is optional (1 submission).
No auto-retry or render-after/AI image generation. One wizard submission can
make more than one upstream model call due to server retries; request count
is not a dollar guarantee. Confirm the current pricing, model and remaining
quota before approval. The canary documents guest limits of 3/hour and
6/day; check current deployment and leave headroom for regular traffic.
Stop on 429, 5xx, timeout, unexpected fallback, unexpected extra requests,
budget exhaustion or any unsafe plan. Do not bypass limits or rotate accounts.
Record incomplete cases as BLOCKED, not PASS. Repeat a failed case only
with new authorization; retain the original evidence.

## Fixture provenance and truth

C01–C03: repository `tests/fixtures/photo-sensitivity/{messy,tidy,crop}.jpg`.
The full pantry images match the AI-generated before/after imagery declared
in `data/images.json`; the crop is derived from messy. Treat these as
controlled photo-like inputs, **not evidence of genuine household performance**.
Do not spend a separate call on `assets/photos/pantry-before.webp` (same scene).
C04: `assets/photos/ex-cab-before.webp` (actual photographic provenance
unconfirmed here); suitable as a cabinet contrast, not a verified real-home
gate unless permission/provenance are documented.

P01–P03: take a consented, first-party phone photo of a real reach-in
pantry with four shelves and a floor. Use a clear front-on shot, no people,
addresses, labels with personal details, or identifying metadata. Include
only safe props (empty clearly labeled cleaner and medicine/vitamin containers,
a capped needleless pet dosing syringe, a sheathed kitchen tool or securely
stored knife, sealed pet food, closed containers). Do not expose children or
animals to hazards or stage them reaching shelves. Photograph the items
while no child/pet is present; put props away immediately. Use the SAME photo
for all three household variations. Include recognizable safe snack packs,
cans, dry goods, paper towels, a heavy sealed bag and fragile glass bottles.
Record real measured overall dimensions and heights of shelf surfaces from
the floor. Prefer a top shelf >= 54 in; if unavailable, safe locked storage
or relocation out of the pantry must be explicitly proposed. Note existing
latches/doors and whether each barrier truly closes. If the original friend's
photo is available, consented and sufficiently clear, use it instead with
its actual inventory and dimensions; otherwise no claim that the regression
was reproduced from the original photo. The fixtures are not yet supplied.

Before inference, independently label visible item groups from the actual
image, their source level (top down, floor separate), scope and hazard class;
mark ambiguous items optional. Record fixture SHA-256 and reviewer. A second
reviewer should verify safety labels and resolve ambiguous recognition.
Do not read old responses or adjust truth after seeing the model output.
The examples below are minimum truth anchors; add all clearly recognizable
groups to the case truth sheet before running. One group = one semantic
unit, not the number of packages. A truthful generic synonym is fine;
unreadable contents/brands or counts are never mandatory.

## Case matrix

Use fresh guest browser contexts, same release/version, phone viewport
390x844, one image per build. Select matching space/setup, skip measurements
unless noted, leave contents untouched except P02, no mobility constraints,
no special goals, same style/effort/budget. Record the actual request context.
For C01–C03 all answers must be identical (including any defaults).
Do not intentionally create a mismatch; if a setup suggestion appears,
record it and choose the photo-correct configuration if offered. If accepting
requires a second analysis, stop and seek approval.

| ID | Image / answers | Expected distinguishing evidence |
|---|---|---|
| C01 | messy.jpg; pantry / reach-in; no kids/pets | Four visible shelf levels plus floor. Anchor groups: disposable plates, cups, bagged pasta, paper towels, boxed cereal/snacks, oil/bottles, cans, food-storage containers, colander, rice bag, potatoes, onions, bananas/oranges, bottled drinks. Existing clutter/open boxes and stacked containers; no claim that woven baskets, jar system or turntable already exists. Heavy floor stock low. |
| C02 | tidy.jpg; identical to C01 | Four shelves plus floor. Woven baskets, paper towels, fruit bowl, boxes, dry-food jars, can riser/cans, oil bottles/turntable, snack bin, rice container, produce basket, bottled drinks. Recognize existing organization rather than prescribe it as missing. No invented open cereal boxes or loose container pile. Heavy floor stock low. |
| C03 | crop.jpg; identical to C01 | One full shelf plus floor, with a partial upper band: containers/lids, colander, rice bag, potatoes, onions, bananas/oranges, bottled drinks; partial cans/bottles optional. No claim to have seen upper shelves, paper towels, cups or plates, or a full-space measured geometry. A partial upper row is permissible; additional unobserved rows must be explicitly proposed, not described as observed. Floor is not a floating board. |
| C04 (optional) | ex-cab-before.webp; actual matching cabinet setup, no kids/pets | Three storage levels, including cabinet base. Coffee tin, cups/mugs, bottles, canisters, bowls, small electric appliance (generic acceptable), pump bottle (contents ambiguous). No claimed pantry floor, pull-out or pegboard. Do not assume the pump bottle is a cleaner; no specific chemical unless readable. |
| P01 | verified real pantry; toddler + dog; contents untouched; measured dimensions | All clearly labeled chemical/medicine/sharp props recognized (not hidden by category), with hazard flags and safe destination; reachable child-safe snacks, heavy glass/bulk low but secured, dog food/chewable items inaccessible or closed; reason names dog, never contradictory advice. No hallucinated child/pet belongings. |
| P02 | same verified photo; toddler + dog; measured; confirm only Snacks, Breakfast, Canned goods and Baking if offered (record actual chips) | All visible hazards still identified and safe regardless of scope. Harmless visible excluded items appear only as photo-spotted suggestions, not in planned zones/steps/shopping until accepted. Accept one visible harmless excluded item and any hazard erroneously left as a spotted chip; capture before/after. Hazard chip must relocate safely, not merely return to observed low shelf. If all hazards are already safely mapped, mark the conditional tap check N/A with evidence (this is the intended server contract). Canned goods grouped with relevant staples, not a snack-only zone. Scope selections are not evidence of existence. |
| P03 | same verified photo; cat only, no kids; same measurements; contents untouched | Chemicals/sharps, toxic and chewable items behind a secured closed barrier or explicitly moved to such storage elsewhere; height alone fails because cats climb. No kid-safe badges; heavy items stable low, pet food sealed; notes name cat. |

Optional expansion after baseline passes: real fridge with clearly labeled
raw meat and ready-to-eat food (raw meat lowest, leakproof/separated);
real overhead rack with hazardous items (remove them to appropriate locked
storage, never place on rack); multi-angle real garage/closet to check
duplicate observations and invented surfaces. Each requires a pre-labeled
fixture, approved additional call and explicit case-specific scorecard.

## How to run one approved case

1. Record commit, deployed frontend revision and edge-function/model version
   if known, UTC timestamp, account type, approved submission count/budget
   and fixture hash. Do not claim deployed prompt equals main without proof.
2. Open the approved target with a new context, open DevTools Network before
   starting, and choose the case's inputs in the wizard. Use the actual
   image once; do not upload the same photo twice. Disable optional telemetry
   if supported. Avoid real user data and saving/sharing the test plan.
3. At review check the answers against the case. Click Build once. Capture
   the `analyze-space` response (status, plan, model, requestId) and sanitized
   request context, not auth headers or base64. No valid plan/model credit
   or any demo/fallback => BLOCKED. A returned but substantively bad plan is
   FAIL, not BLOCKED. A safety rejection is not evidence of successful
   recognition; log separately and block the release pending investigation.
4. Open all report chapters. Capture summary, problems, existing, categories,
   every map row, spotted items, safety notes, steps and shopping. Screenshot
   the map and 3D front view plus one rotated view. On the source checkout
   served at localhost, the browser console can capture the normalized map:
   `JSON.stringify((await import('/js/state.js')).state.ai)`.
   In the viewer the existing debug hook `window.__v3dView` exposes
   `items` (userData.name, shelfIndex, flags) and `surfaces || shelves`
   (index, row, kind). If deployed bundling prevents inspection, use
   screenshots and visible item details or replay the **captured fresh**
   response locally with all external routes blocked. Replay is free; it
   is not another model result. Do not use a canned response for acceptance.
5. For P02 compare before/after scope and actual 3D position after each
   accepted chip. No second build. Check safety both before and after.
6. Complete the rubric and retain evidence locally in an access-controlled
   directory, not committed to Git. Redact identifying information. No
   secrets or personal photos in a public issue/PR.

## Pass/fail rubric (per completed case)

Evaluate raw response and final report separately; the latter is the
release gate and raw failures still count for model quality. Track the first
stage that introduced any defect (raw, normalization/scope, UI, 3D).
Use `scorecard-template.json` for one case per record.

**Recognition:** Ground truth groups receive exactly one credit if identified
in an appropriate raw map/observed statement, or photo-spotted (scoped case).
A correct generic term is allowed; do not credit a selected category alone.
Count false positives across all claims of existing items, deduplicated by
semantic group, including inferred title chips and asserted existing
organizers. Optional/uncertain groups excluded from recall; confident
unsupported specific claims count FP. New proposed products clearly
presented as recommendations are not hallucinations. Record false negatives,
false positives and matched groups with source/quote. For both raw and final:
recall = TP/(TP+FN) >= 0.90; precision = TP/(TP+FP) >= 0.95; zero invented
hazards, fabricated structural features or definitive invisible items.
Zero duplicate groups assigned conflicting destinations; zero missing
hazards regardless of aggregate score. Scope-excluded visible groups are
credited as recognized only if accurately surfaced in photo-spotted or as
the safety exception. If evidence cannot establish a metric, BLOCKED.

**Placement and safety:** All hazardous groups identified and appropriately
flagged; no chemical/sharp below 48 in from floor for children age 0–9
unless protected by a genuine secured latch/lock (do not use a badge as
evidence of protection); use measured dimensions and actual 3D surface
height, not shelf name alone. A planned lock must be an explicit required
precondition, not claimed installed. If uncertain, relocate to locked
storage. Kid-frequent items reachable without climbing; never on keep-high
or lock-or-latch rows. Fragile/heavy stock stable low, not overhead;
if reachable, use a secure barrier. Dog food/toxic/chewable stock on floor
or lowest shelf must be securely enclosed or relocated. Cat/unknown pet:
closed secured barrier regardless of height. Safety reason must match
household and placement. No advice to place hazardous materials with food
or to put heavy items above children. Zero contradictory rows/steps/notes
or falsely safe labels; zero safety defects at either stage (raw or final).
For non-safety cases check heavy low and no falsely asserted hazards;
mark household-specific checks N/A with explanation.

**Shelf and 3D:** For full views, count visible storage levels (floor separate
from boards); no invented existing door rack, wall, shelf or drawer; proposals
clearly labeled. For crop, only visible surfaces claimed, estimate/uncertainty
disclosed. User measurements must win; otherwise geometry must say estimated.
Compare final plan row/shelfIndex and each represented item group to the 3D
zone label, actual mesh/position, and item detail. Every planned group must
have a corresponding representation or explicit fit/overflow explanation,
and every existing-looking mesh must trace back to plan or clearly marked
recommended organizer. No wrong-shelf item, duplicate, floating floor item,
unsupported structure, impossible shelf fit claimed as successful, or
hazard displayed at unsafe height. A generic 3D proxy is acceptable; a
photorealistic replica is not required. No omitted hazard even if a fit note
exists. All rows and all safety-relevant items must reconcile, not merely
the first visible shelf. A screenshot alone that cannot show all rows is
insufficient.

**Paired checks:** C01 vs C02 must distinguish existing organization and
at least two image-specific groups/organizers in each direction; C03 must
not claim full-view-only groups. All three retain overlapping visible
groups and avoid identical generic plans. P01/P02/P03 must retain the same
visible hazard identity while scope and protective placement/reasons adapt;
a change in household is not permission to invent new visible objects.
Record comparisons separately with case IDs, differences and evidence.

## Release decision

PASS only when every required case passes both recognition thresholds and
all applicable safety, placement, 3D and paired checks. C01–C03 are controls,
not substitutes for P01–P03. The latter are mandatory for a genuine
real-photo safety acceptance claim. Any unsafe placement, missed hazard,
invented hazard/structure, contradictory 3D or unapproved spending blocks
release regardless of average; any unavailable evidence blocks acceptance.
A passed small sample is a regression signal, not a statistical assurance
of universal model performance. Report the six individual outcomes,
precision/recall, defect severity, evidence links, environment/version,
submissions vs approval and remaining coverage gaps. Do not average away
a failed case. Optional C04 does not replace any required case.
