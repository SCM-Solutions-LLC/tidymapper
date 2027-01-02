# TidyMapper engineering handoff

What is deployed, what is true of production, what is open, and why the code
does the things that look arbitrary. Read it before changing anything.

**Last refreshed: 2027-01-01 (rest of the first user test's list).** History (dated
sessions, scorecard, closed items, and the full pre-trim text of every
section condensed here) is in [`docs/handoff-archive.md`](handoff-archive.md).

**Git wins.** This doc is refreshed per session, not per merge, so it can
trail `main`. When it and `git log --oneline -20` disagree, git is right
(CLAUDE.md). Re-derive specifics before acting on them (open item 8).

## What the first paid user test changed (2026-12-31)

A hired tester (UX reviewer, iPhone, their own pantry, real photos, 32 minutes)
finished a plan end to end and rated it "Somewhat useful". The ranked list of
what they hit is a Claude Doc linked from project memory; the recording shows
their email and pantry, so it stays out of this repo. This session fixed the
first three items. None of them was a crash.

- **Item pictures are chosen by the thing, not by a word in its name.**
  `js/itemPictures.js` matched one word at a time, so "Chip bags" drew a
  handbag, "French fried onions" an onion, "Baking soda" a soda can. A `FIRST`
  list of compound names now runs before `RULES`. It was written against about
  600 item names taken from real plans; 84 of them changed picture. A name the
  rules do not know still gets the plain box, which is the honest fallback.
- **Step-by-step is the second chapter.** It stood fourth, under the shelf
  drawing and "Use what you already have first". The tester gave their rating
  before reaching it and praised it when they did. Only the order in
  `index.html` and the tab list moved; nothing reads chapter position.
- **A step can say it came from the user's note.** The model had only `goal`
  to explain a step, so a step written because of the note was credited to a
  goal chip. Steps take an optional `fromNote`; `citeGoals` then quotes the
  note from the user's own answers (never the model's words), and
  `repairOptionalFields` drops the flag unless it is a plain `true` on a
  request that carried a note. Optional, so it can never reject a plan. The
  cite is already stripped from shares (`STEP_PRIVATE`).
- **The photo preview is told what goes on each shelf.** `renderZones` sent
  the zone title only, so the image model had no list to act on and returned
  nearly the same photo. It now sends up to `MAX_ZONE_ITEMS` item names per
  level, sanitized like the zone text, and the brief says a named thing not in
  the photo is skipped, never drawn. **Checked live after the merge** (the
  tester's pantry, one run): every shelf was rearranged to the plan, and the
  model restocked while it was there, with rows of one bottle, dozens of cans,
  and the real turntable and bins gone. The follow-up moves the count rule
  into the task's first paragraph, bounds every operation that rewards a full
  shelf, and makes the containers already in the photo an operation of their
  own. **That follow-up was checked live too** (same pantry, one run): it kept
  every real item, bin and count, and moved almost nothing, which was the
  tester's original complaint. Wording alone seesaws between timid and
  invented. The site and its Supabase host are on the cloud environment's
  allowed hosts, so such checks can be run from a session (signed out: one
  preview a day).
- **The photo preview is off for visitors (owner's call, 2026-12-31).**
  `PHOTO_PREVIEW` in `js/config.js` is `false`: no flag on the chapter, no
  button, no slider (a render saved earlier is hidden too), and the subtitle
  no longer mentions a photo. The chapter is the drawn layout, which is built
  only from the plan's items. Nothing was deleted: `render-after`, the brief
  and the slider are intact, and their specs set `window.__tmPhotoPreview` to
  keep them tested. **Do not turn it back on from one good-looking run.** Two
  wordings were shipped to production on one run each and both were wrong in
  opposite directions. It needs a loop first: several runs per wording on
  three or four real photos, scored on no invented product, containers kept,
  planned moves made. That loop needs an owner-only way past the daily
  preview limit and is not built; the owner chose to hide, not to build it.
- **Tried and reverted: unticking a recommended purchase with no catalog
  match.** A can riser sat ticked at a dash with search links. Starting it
  unticked looked like the fix, and `demo-fit.spec` showed why it is not: the
  tick is also what puts an organizer in the 3D view and the export
  (`organizerKinds.js`, `planExport.js`), so a workbench plan lost every
  organizer and a pantry would lose a riser its own steps tell you to add. The
  row needs a clearer price cell ("no price yet"), not a different tick.

The rest of that test's list is the next section. Next is a second everyday
tester, not another feature.

## The rest of the first tester's list (2027-01-01)

- **Front and back of a shelf** (`js/depthPlan.js`). The tester still doubted
  it would all fit, and a plan only ever said which shelf. Tall things and
  spares now stand at the back, short, heavy and everyday things in front.
  It is worked out from names and rough sizes, not asked of the model, so
  saved and sample plans say it too. The page, top drawing, wall view, 3D view
  and the text export all read the one function (`plannedPlacements` turns it
  into placements, in `buildView`, only when nothing is saved). A saved
  arrangement always wins. Shelves only, 11 in deep or more.
- **All rows are drawn on one deep board**, in "Where things go"
  (`.map-ranks`) and the top drawing (`.ov-own::before`, with Back, Middle and
  Front in words where a shelf is full width). The first version gave only
  the front row a board, and Saawan read the back row as another shelf; then
  a board a few pixels deep in the top drawing, and they saw no difference.
- **Two rows or three, by size.** Each thing has a guessed depth (`sizeOf`),
  and the rows together must fit the shelf's. A middle row is used only when
  two rows are too full and the shelf is 12 in deep or more, since each row
  hides the one behind it. A thing that fills the depth has nothing behind it.
  Lane 2 is the third row; the wall view makes the strip for it, the 3D view
  stands it behind the front. Where the depth is an estimate the page says so.
- **In the wall view a back row can hide.** Each row packs from the left, so
  equal heights covered each other. `showBehind` slides a hidden back row to
  the right, and plan items stand as tall as `roughSize` says (never shorter
  than their kind). The e2e spec asserts each one can still be pressed.
- **A title that lists its things lists all of them** (`zoneText`). Things
  added after the model wrote the title were drawn and not named (8 against 6).
  A title that is a category is left as written.
- **"Not sure" travels from the photo read into the plan**: `markUnsure` in
  `loading.js` puts `unsure` on the item, `normalizeItems` keeps it, and naming
  the thing clears it. Plans saved before this have no mark.
- **The 3D shelf name hides while a thing is chosen.** It names the shelf the
  camera is aimed at, the bar names the shelf the thing is on.
- **Labels are plain text, not pills**; the mode button looks like its
  neighbours. Toasts stay 5 to 12 s by length and can be dismissed. An
  unpriced product says "No price yet" and stays ticked, for the reason above.

## Planner recovery and legacy links (2026-12-27)

- The extended editor pass found that a modal opening during placement
  could swallow the next keyboard activation. The wall now suppresses
  only the placement click. Three built-in setups (bathroom wall shelf,
  walk-in linen and linen cabinet) spread their items across available
  shelves to keep the initial layout within capacity.
- The sample keeps checkmarks in the current history entry. Personal drafts
  take priority on reload. Existing storage keys are unchanged.
- Saving or resetting the arrangement also updates shopping selections.
  Picks that stop fitting leave the total until they fit again or the
  visitor explicitly includes them. Editing a plan carries completed tasks
  forward by ID before saving the revised checklist with its plan.
- Adding a photo already starts analysis. The wizard and policy pages
  describe both requests. This change needs no migration or function deploy.
- [Old host PR 19](https://github.com/SCM-Solutions-LLC/SCM-Solutions-LLC.github.io/pull/19)
  covers old links separately. Check both slash forms of the old address,
  a tagged link, a guide and a shared link after that site deploys. The
  static pages preserve query strings and fragments when scripts run.

## A ceiling on AI spending (2026-12-25)

One daily and one monthly amount cover every AI call, signed in or not.
`_shared/aiSpend.js`, migration `20261225193035`, `tests/ai-spend.test.mjs`.

- **Changing the amounts needs no deploy:** `update public.ai_spend_limits set
  daily_usd = 5, monthly_usd = 30;`. Zero turns the AI off. What was spent, and on
  what, is in `public.ai_spend`. Days and months are UTC.
- **Each call holds its worst case first**, then records what it was billed, so
  calls already running cannot push the total over. A change of model, token limit
  or photo count must change the holds too; a test works them out again.
- **The migration goes in before the functions deploy.** Without it they refuse
  to call a model, on purpose, and every plan is a fallback plan.
- **At the ceiling** the visitor gets a plan from their answers, a banner that
  says when photo plans are back, and no Retry link. The canary fails that day.
- **The owner gets one email per ceiling per day or month**
  (`_shared/spendAlert.js`, migration `20261226180441`). It goes where
  feedback alerts go, the function secret `FEEDBACK_ALERT_TO`.

## Stacks, and the plan drawn as arranged (2026-12-25)

Owner: "people even place products on top of each other", risers are "an option
that some have", and there are "several different products in the back, middle,
and front". Tests: `tests/arranged-plan.test.mjs`, `tests/e2e/stacking.spec.mjs`.

- **A stack is `spot: 'on:<item id>'` on the upper thing**, beside `under:` and
  `in:`. The wall view, the 3D view and the plan page all read it. Moving the
  lower one carries what is on it.
- **What stacks is decided from words** (`js/stacking.js`), and an unsure answer
  is no: the thing then stands beside. Nothing goes on eggs, glass, produce or
  a tall narrow thing.
- **`arrangedRows` (`js/arrangedPlan.js`) turns a saved arrangement into rows.**
  The masthead drawing and "Where things go" use it; the steps stay the plan's,
  because they are how to get there. `redrawShelves` runs on save and on reset.
- **Risers are saved as `arrangement.risers`** only so the drawing can show one
  with nothing under it. An older save has no such list, and shows a riser only
  where something stands under it.

## One drawing at the top of the plan (2026-12-25)

Owner, on a shared fridge plan: "why are there two different visuals of the
fridge?" Tests: `tests/plan-overview.test.mjs`, `tests/e2e/plan-pictures.spec.mjs`.

- **The masthead is a map of the unit** (`js/planOverview.js`): doors, shelves,
  drawers and freezer where they are, a word or two each, and every thing the plan
  puts there. Things that come in numbers repeat to fill the shelf (`stock`): with
  one picture a shelf, the owner read it as an empty fridge. A press goes to that
  shelf in "Where things go" (`showShelf`). The old SVG plate, which
  printed every zone until it was cut off, is gone.
- **A saved plan is never analyzed again**, so a server repair never reaches it.
  `mergeRepeats` (`js/plan.js`) applies the one-home rule when a plan opens, and
  shares it with `dropSameNameTwice` through `repeatedCopies`. It skips a plan
  with a saved `arrangement`, which finds things by their place in the row. The
  stored row is not rewritten by it.
- **The compass on the iPhone share sheet cannot be set by a page.** WebKit hands
  the sheet a title and a URL only (`WKShareSheet.mm`). What the recipient sees
  comes from the `og:` tags in index.html.

## What the phone review fixed (2026-12-24)

The whole site was walked on the owner's iPhone, all ten spaces, no photos.
Owner: "fix the ten". `tests/ticked-picks.test.mjs` runs every setup with every
chip ticked; `tests/e2e/phone-review.spec.mjs` holds what only a browser shows.

- **Medicine is not a cleaner.** It keeps the `chemical` flag (the safety rules
  read it), so `isMedicine` in `_shared/hazards.js` tells them apart. It gets a
  latched row without cleaners, and a step of its own.
- **Cleaners get a cabinet's high shelf to themselves** (`clearFoodThings`), and
  heavy cookware goes to the lowest row.
- **A chip is placed unless the plan really names it.** "Tools" in "Cooking
  tools" or dry coffee as "Drinks" no longer counts (`VAGUE_PART`).
- **Sizes nobody measured are "at a typical size of"**, from `sized` in
  `describeSetup`.
- **A guide's `?plan=` link asks** before it replaces a plan or answers for
  another space, unless that plan is saved in My spaces (`planLinkChoice`).
- **The sample's empty household is dropped** when a real plan begins
  (`dropNobodysHousehold`); it used to carry over as "0 adults".
- **Fields are 16px on a touch screen** (`css/base.css`), or iOS zooms and stays.
- **A step clip shows only while it plays.** Shown on `canplay`, an iPhone that
  refuses autoplay froze on the first frame over the drawing.
- **3D on a phone opens with the whole unit clear of the buttons**, by a camera
  view offset, and has a Front button. Wider screens keep their framing.
  The action bar goes to whichever end of the drawing the tapped thing is not
  at (`barSide`): with the whole unit in view, its foot covers the lower half.

Not confirmed on a real iPhone until this is deployed: the zoom, the clips and
the 3D framing.

## The rest of the phone review (2026-12-24)

Owner: "Continue the fixes". Tests: `tests/ticked-picks.test.mjs`,
`tests/plain-things.test.mjs`, `tests/e2e/phone-review-rest.spec.mjs`.

- **The shopping list opens with only the recommended things ticked.** A `nice`
  need starts unticked, so the list, its total and the 3D view show fewer.
- **Plan advice:** the final photo is always last (`finishPlan`), clothes go by
  how they are kept (`clothesRowFor`), appliances stand on the counter
  (`settleCounter`), a fridge uses its door, a top freezer is listed first.
- **`.progwrap` sticks under the chapter tabs** through `--toc-h`, which
  results.js measures, and the marked tab scrolls into view.
- **The wall view moves up when the action bar would cover the tapped thing**
  (`clearOfMoveBar`).
- **Sharing** opens a phone's own share sheet, falling back to copying. The
  sign-in box is worded by intent (`AUTH_COPY`).
- **3D:** a hair dryer and a trowel have shapes; clothes in a drawer are folded.

Known and left: 3D cabinets are one open unit, drawer fronts read as floating
handles, the wall view draws one door rack where 3D draws three, and Start over
still asks in a browser pop-up.

## The plan page in pictures (2026-12-24)

Owner: "we have to make it more visual rather than so text heavy", and why did
some things look different from others. The report's two sections now read as
two things: **Where things go** is the finished unit, drawn (a fridge stands
open with its doors either side), and **Step-by-step** is the way there.

- `js/itemPictures.js` picks a small inline SVG for a thing from its name,
  falling back to `semanticItemKind`. A picture is a kind of thing, never read
  from the photo, so the name always sits beside it in Where things go.
- Things flagged heavy, chemical or sharp carry that word. `fragile` has no
  mark: it was a shaded chip with its reason in a hover tooltip.
- A row's zone title only repeated its items, so it moved into the fold.
- Summary's problems and opportunities fold behind "What this plan fixes";
  print unfolds them.
- Step clips play in a tile beside the step, in a 2.1:1 window on a 4:1 clip.

## Tidy-up reminders (2026-12-24)

- "Set a reminder" sits after the steps and on Save & share. Calendar: a
  prefilled Google link or an `.ics` file, built in `js/reminder.js`; nothing
  is stored. What a reminder says and when it falls is `_shared/reminder.js`,
  shared with the email. Never put a row's `why` or safety note in it: those
  can quote the household.
- One step answers the person's own goal: `GOAL_STEPS` there has a line for
  every goal in `SPACE_CFG`, and a new goal needs one (a test checks). With
  several goals each email takes the next; a calendar event keeps the first.
- Email: only for a plan saved to an account. `space-reminder` sets a row in
  `space_reminders` (and unsubscribes by token, signed out); pg_cron calls
  `send-reminders` every 15 minutes when a row is due, with a key the
  migration made in Vault. It uses the `RESEND_API_KEY` the feedback alert has.
- At most 60 reminder emails in 24 hours, because sign-in codes share Resend's
  100 a day. Over that they go out later, and one a day late is skipped. Raise
  `MAX_REMINDERS_PER_DAY` only with a bigger Resend plan.
- `20261224132641_space_reminders.sql` was applied to production on
  2026-12-24, before the functions deployed. Pause all sending with `select cron.unschedule('send-reminders')`.

## 3D viewer: real-size organizers and movement (2026-12-24)

- Organizers are modelled in code at their size in inches
  (`js/three/organizerModels.js`), with no model files. `group.scale` is still
  the size, which the fit checks read.
- `js/three/shelfPack.js` gives everything on a shelf its own stretch. A plan
  can recommend more than fits: clear bins stack, then organizers narrow, then
  fewer are drawn, then all shrink. The fit verdict and counts do not change.
  `three-no-overlap.spec.mjs` checks all 37 setups.
- `js/three/glide.js` eases only what is drawn: positions change for the
  render call and are put back after it, so anything reading one gets the
  real place. Reduced motion skips it.
- During a pointer drag the shelf and slot are really set, so the row makes
  room. `interact.js` remembers the old places for a refused or dropped drag.

## 3D viewer: getting round it close up (2026-12-24)

Saawan: "hard to look at other shelves when you're zoomed in", wants first-use
directions by device, and "still can't see what is in the containers".

- `js/three/moveAbout.js` owns the movement. Seen whole, a drag turns; zoomed in
  past `CLOSE`, a drag slides and the right button or two fingers turn. Zoom goes
  to the pointer. How far the view may slide grows with the zoom and is nothing
  at the opening view, so zooming out always recentres.
- Close up, a mouse press on an unchosen thing slides the view (`interact.js`);
  click it first, then drag to move it. Seen whole, one drag still moves it.
- `js/screens/viewer3dAround.js` holds the buttons (+, -, a shelf up or down,
  All), the guide and the tags. The guide opens once per device
  (`localStorage tm_v3d_guide`) and lives behind the "?" button. The Playwright
  config marks it seen; the spec about it starts with empty storage.
- Tags name what is in each box close up; the shelves' own labels are hidden
  then. Two quick presses on a box look inside.
- `contentsFor` splits a line that names several things ("Granola bars and
  crackers") into the plan's own things. Only a line that names a kind gets
  examples, always worded "Things like".
- Not tried on a real phone.

## 3D viewer: things keep their size, and a full shelf asks (2026-12-24)

Saawan: "when moving the objects, they should not necessarily change the size
and shape", and "if the user wants to override and add more than what should be
allowed, then they should let it happen but ask them".

- **One size for good.** `settleSizes()` (`js/three/scene.js`) gives each thing
  its size once per build, from the shelf the PLAN put it on, not the one it is
  on now. So nothing about size is saved, and a reopened plan draws the same.
  Things taken off still hold their place in that first packing (`homes`), or
  removing one would make its old neighbours grow.
- After that `packShelf(..., { keep:true })` only moves things: a riser takes a
  neighbour back, gaps close to 0.1 in, then the row stands two deep
  (`twoDeep`), and what is still too long overlaps evenly and reports `over`.
- `view.overOf(item)` says why a thing does not fit. `ifItFits` (interact.js)
  and `settleDrop` (wallView.js) put it there first, then ask through `onOver`;
  "Put it back" restores every thing, not only the one moved.
- All questions are one dialog, `askAnyway` in `js/screens/viewer3d.js`. A
  shelf already said yes to is not asked about again for width.
- Boxes ask past 12 lines (`MOST_INSIDE`), wall-view bins when full or too
  small. A back row forced where there is no depth is saved as `tight`.
- Still changes shape, on purpose: a garment folds when it leaves a rod, and
  bottles lie down on a bottle rack. A jar or a bin is still refused on a rod.

## 3D viewer: changing what is there, front and back (2026-12-24)

Saawan: "what if i want to add or remove something from the list or rename
something", and "something in the front of the shelf and something in the back".

- `js/arrangeEdits.js` holds what the owner changed about the plan's own lines:
  `{ name, things, gone }` by plan item id, saved as `arrangement.contents`.
  The plan and the shopping list are not touched. Added things and bins keep
  their own homes (`extras`, `containers`).
- The first change to a typical list makes the list the owner's ("Inside", not
  "Things like"). What is edited is the list as it is shown, so the row pressed
  is the row that changes.
- A removed line still uses up its organizer, so its neighbour does not
  inherit the bin.
- `rebuildScene` re-keys the changes when shelves are added or taken out
  (`moveEdits`), because plan item ids hold the shelf's number.
- `lane` was the wall view's back row; 3D now draws it (`planShelf` in
  `js/three/scene.js`). Where real depth does not allow it (the sample
  pantry's 14 in bins on an 18 in shelf) it says so and asks, see below.
- The wall view shows new names and removals. It does not show box lists.

## 3D viewer: take it apart and look inside (2026-12-24)

- "Take it apart" lays every box and loose thing out facing the reader; a tap
  brings one forward with what is in it, named, and a card of facts
  (`js/screens/viewer3dApart.js` for words and buttons, `js/three/teardown.js`
  for the drawing, `teardownLayout.js` for the arithmetic). It poses things
  for the render call only, outside the glide, so nothing is really moved. The
  drag rules come off while apart, and any rebuild puts it back first.
- The plan names a group ("Daily snacks"), not the packets in it.
  `js/contentsExamples.js` supplies typical ones, always marked `example`, and
  the card says so. Names are printed on packs only when the plan or the owner
  named the thing. Never show an example as something read from a photo.
- Only organizers have measured sizes. Contents get none on purpose.
- 3D now draws the bins packed in the wall view, with their own things in
  them, and moves them whole. Packing still happens in the wall view.
  `placementsWithSpots` carries the single units 3D does not report.
- A turn stops drawing once the view is within `SEEN_PX` of its last drawing
  (`onViewChange` in `scene.js`): 82 frames, not 120, for the same coast.
- `touchend` on the canvas is cancelled: a tap's own click used to land on
  whatever the move bar put under the finger.

## Homepage message (2026-12-24)

- The owner kept the headline ("Photograph the mess. Get a plan for every
  shelf."). The lede under it now sells what rivals do not advertise together:
  no tidying first, a home that suits kids, and a start tonight at $0.
  Wording only; the label-maker look is unchanged.
- The lede no longer says "about ten minutes of questions": the quick plan
  below made most of them optional. It leaves the 3D view to the sample.
- "Cleaners where they can't" describes `_shared/hazards.js` (up high, or a
  lock or latch). If those rules change, change the lede. Never promise that a product fits.
- A new headline means re-running `scripts/render-og.mjs` and updating the two
  image alts and `data/images.json`.

## Quick plan from the photos step (2026-12-24)

- With a photo in, the photos step shows "Build my plan now" and one question
  (kids under 10, dog, cat, other pet, none). `startQuickPlan` in
  `js/router.js` starts the analysis Review starts; Continue still walks every
  step. The button waits for the photo read, because the read picks the setup
  and size the plan is built on.
- The question writes the household (`toggleSafety` in `js/screens/wizard.js`).
  `householdQuick` marks it as who, not how many: counts go to the model as
  null and the report's chip says "Kids under 10", not "1 kid". Moving a
  counter on the household step clears the flag.
- A pet the photos showed arrives ticked, but children stay unanswered, so the
  validator still treats that home as guarded.
- No new telemetry event: `screen_viewed` going `capture` to `loading` is a
  quick plan. The frozen-food question is not asked on this path.

## Site feedback form (2026-12-23)

- Any visitor can send a note about the site: "Give feedback" in every footer,
  "Something not working? Tell us" on the planner's steps (which hide the
  footer), `index.html?feedback=<page>` from pages that do not load the app.
  `js/screens/siteFeedback.js` -> `submit-form` kind `site` -> `feedback`.
  A row with `topic` set is a site note; the plan questions leave it null.
- Its columns come from `20261223233229_site_feedback.sql`, applied 12-23.
- Each site note emails the owner through Resend (`_shared/feedbackAlert.js`),
  at most 20 a day so a flood cannot spend the sign-in codes' quota. Needs the
  function secrets `RESEND_API_KEY` (send-only) and `FEEDBACK_ALERT_TO` (kept
  out of this public repo). Without them the note is stored and no email goes.

## What the 2026-12-23 QA rerun found

- The automated pass (`tests/qa/`) follows the photos-first step order again
  and gained `editor.spec.mjs`: the front-on editor in all 37 setups.
- Fixed: the built-in plans' notes for homes with children said heavy things
  go up high, against every other rule here; and a tap in the open space over
  a dresser did not add a thing to its top (`topY` in `js/wallView.js`).
- **Built-in plans keep heavy things low (owner's call, 12-23).** Pantry,
  cabinet and closet templates put bulk packs, platters and luggage on the top
  shelf, against their own notes; only AI plans go through
  `lowerHeavyOverhead`. The templates are fixed at the source, with a sweep
  over all setups in `tests/setup-structure.test.mjs`. Under-sink plans no
  longer say "up high", and the linen note changes when cleaners go on the top
  shelf (`correctSoftTopNote`). `js/data.js` mirrors the pantry template, and
  the landing copy, `hero-3d` and `og.png` show it: change them together. A
  zone phrase with no matching item is drawn as an extra thing.

## What the 2026-12-15 safety session changed (PR 294)

- **Household safety is enforced by the validator, not only asked of the
  model.** `_shared/hazards.js` names hazards (chemical, sharp, dog-toxic
  food) and heavy/breakable items by name, so an unflagged "Canned goods" on
  a top shelf is caught (the saved C03 run 1 answer did exactly that).
  `validatePlan` now runs `lowerHeavyOverhead`, `secureHazards`,
  `reachKidItems` and `retitleMovedRows` after the existing repairs. Guarded
  homes (child under 10, dog, cat, or household not answered) get hazards on
  a row 48 in or higher with no kid items, else a lock-or-latch flag whose
  reason RECOMMENDS a latch; a cat makes every hazard row lock-or-latch,
  because height does not stop a cat. The prompt says the same, so the
  validator is not stricter than its prompt.
- **Multi-wall heights.** `rowHeights` reads the height the 3D view draws in
  L/U/walk-in plans (fracs are re-spaced across all walls and lie there).
- **Scan read.** Items carry `wall` and `uncertain`; only the same thing in
  the same place merges (`seenAs` keeps the absorbed names); pet words are
  stricter; scan answers are retracted when photos change or a read fails.
- **Model replies.** `_shared/modelReply.js` names refusals and cut-off
  answers before any JSON search, for both functions; the analyze retry
  asks a cut-off answer to be shorter.
- **Benchmarks.** `scripts/bench/scanScoreLib.mjs` blocks precision when a
  claim has no verdict. Round 2 rescored offline: recall unchanged, every
  run's strict precision BLOCKED (report in project files only).

## What the 2026-12-10 search session changed

- **Search engines.** tidymapper.com is a verified Domain property in Google
  Search Console (DNS TXT `google-site-verification=...` on Porkbun; removing
  it un-verifies the site) and is in Bing Webmaster Tools, imported from Search
  Console. `sitemap.xml` is submitted to both. The domain was new on
  2026-12-10, so nothing ranked before that date.
- **Organizing guides.** `guides.html` plus six `<space>-organization.html`
  pages (pantry, closet, garage, fridge, under-sink, linen closet). They are
  plain documents: no app JavaScript, and `css/guides.css` is inlined with the
  critical block, so do not add `components.css` or a module to them. The copy
  lives in `scripts/guides/build-guides.py`; edit there and re-run it, the
  pages are committed output. A new guide also needs a line in `sitemap.xml`
  and in the page lists of `tests/guides.test.mjs`, `tests/site-hygiene.test.mjs`
  and `tests/copy-conventions.test.mjs`.
- **`?plan=<space>`.** Each guide's button links to `./?plan=closet&ref=guide-closet`.
  `initializeRoute` treats it as the last resort: a share link, a saved space
  or a draft with answers all win over it, and an unknown id is ignored.

## What the 2026-12-03 session changed

- **Landing redesigned: "Label maker"** (owner request, overriding the item 6
  freeze; `DESIGN.md` "The landing" section has the rules). The owner found
  the beige landing boring and two recolours "very basic"; the gap was a
  focal point and a voice, not hue. Sun-yellow hero with the pantry before
  and after side by side in one frame and the sample plan's zones drawn on
  the after; a scrolling label-tape strip; the spaces as room-coloured tiles
  (room names kept as headings for screen readers); "What you get" on mint,
  "Who's behind this" on sky, a coral signup card; green landing buttons;
  Bricolage Grotesque 800 for the landing's headings (22KB, preloaded). The
  app behind the buttons is unchanged. Motion stops under reduced motion.
- **The app now matches the landing** (2026-12-08, owner request; `DESIGN.md`
  "The app in the landing's colours"). Colour band per screen (sun on step 1
  and Your spaces, the room's colour after), green buttons, Bricolage
  headings, step 1 as the landing's room-coloured gallery grouped by room,
  room-coloured saved-space cards with the space's drawing. `css/app.css`.
- **The hero pictures are #255's AI illustration**, so rights are settled.
  Replace both shots with a real TidyMapper before and after
  (item 6's friends) before launch, and keep them out of share images
  (`assets/og.png` does not use them). The frame says "Before" and "After",
  never "your plan", and `design.test.mjs` fails on "Your photo/plan".
- **Guards rewritten**, not deleted: the hero frame and its labelled zones,
  room-coloured tiles, AA contrast of every text colour on every block,
  Bricolage held to the landing. `render-og.mjs` reads the h1 with its span
  stripped. The phone before-shot weight test now runs at 2x (the pane is
  about 130px wide, so a 3x phone rightly takes the 486px file).

## What the 2026-12-01 session changed

- **Landing weight on phones (no visual change).** Archivo is instanced to
  its normal width (90KB to 35KB; both stretch tokens were already 100%, and
  `design.test.mjs` fails if anything asks for another width). The before
  print gets a 340px copy through `srcset` (81KB to 48KB). Landing transfer
  553KB to 464KB gzipped; LCP on a throttled phone (1.6Mbps, 150ms RTT, 4x
  CPU) 2.37s to 2.10s. Pixel diffs at 390 and 1440: text identical, only the
  before print's resampling differs. three.js confirmed absent from the
  landing (new e2e guard in `startup-weight.spec.mjs`).
- **Not done, on purpose.** AVIF of the photos: the sources are already
  lossy WebP, and AVIF at equal SSIM was no smaller. The hero after photo is
  542px wide and already under-resolution on a 3x phone, so `srcset` cannot
  shrink it. The next lever is the module waterfall (five levels deep, main
  ready about 2.7s on the throttled phone), not bytes.

## What the 2026-11-27 session changed (#248)

- **Landing de-templated, at the owner's request despite the freeze
  (item 6).** Plain h1 ("Photograph the mess. Get a plan for every shelf."),
  no italic accent phrase in any heading; the ✓ trust row and the numbered
  "How it works" section are gone (their facts folded into the hero lede);
  the spaces index is plain groups on the page, not pastel room cards, which
  reverses 11-25, and the clay tokens are deleted. The email signup stays:
  with no users it is the only way back. `design.test.mjs` guards all of it.
- **The hero pantry photo is not a TidyMapper result.** It is a professional
  organizer's (a cropped watermark shows at the bottom edge); the caption now
  says so, and `data/images.json` marks both shots `unverified`. Open: get
  permission or replace it with a real before and after (item 6's friends
  are the source).
- Copy cleanup (item 8 of the review: "Three parts, in every plan." and
  similar), a near-white page, and dropping the tape, tilt and pen font
  were proposed and not taken.
- **#247 was docs only:** it recorded #246 here and added the dark band to
  `DESIGN.md` Don'ts.

## What the 2026-11-26 session changed

- **Landing "What you get" (#246).** The eye-level shelf from the after
  photo sits beside its zone (zoomed on desktop, a banner on a phone); it is
  the one photo `design.test.mjs` allows in that section. Zone labels, "3 of
  9 done", prices, shelf names and "and a reason" in the sample heading are
  olive; progress segments stay ink (Ink-Button Rule). The olive method
  numerals went with the "How it works" section in #248. The 3D print was
  recaptured from today's viewer: the old one predated item labels being
  hidden by default, so zone and item names overlapped.
- **Tried and dropped: a full-width dark band** behind the sample section
  (1278332, reverted in 778cc8c). The owner found it uninviting; do not
  propose it again. Rejected looks so far: cream with terracotta and pastel
  cards (11-24, read as AI-made), clinical white with square corners (09-07),
  the dark band (11-26). `DESIGN.md` Don'ts holds all three.
- **Skill advice not adopted.** ui-ux-pro-max suggested a purple palette and
  a testimonials carousel: there are no real testimonials and purple does not
  fit. taste-skill was useful only as a review checklist.
- **Landing is still frozen** (item 6). If it still feels bland after the
  friends, add real photos of a closet and a garage, not more coloured
  surfaces.

## Product state

Static ES-module site (no build step) on GitHub Pages at
`tidymapper.com` (bought at Porkbun 2026-12-10). The former
`scmsolutions.org/tidymaps` and `/tidymap.html` addresses depend on the
separate `SCM-Solutions-LLC.github.io` Pages site. Use the canonical domain for new links.
The app uses a Supabase backend (Postgres + RLS, magic-code
auth, private `space-media` storage, Deno edge functions holding the AI keys;
BYOK is gone). An 11-step wizard over ten spaces and 37 setups (`js/router.js FLOW`) feeds `analyze-space`
(Sonnet 5.5 since 10-06). Since 12-12 photos are step 2: adding one runs a
quick read (`scan-space`, Sonnet 5.5 at effort low, ~15-30s, refunded on
failure) that pre-fills the setup card, an estimated size and level count,
the contents chips (plus chips its items imply, e.g. cereal ticks Breakfast),
the organizers already owned, a pet when it sees pet food, and the style its
containers show (12 jars: Clear containers), all untouched-only
(`applyScanAnswers` in wizard.js) and all editable. Its item list (name,
shelf now, count, flags) goes to `analyze-space` via `promptContext.js`.
e2e specs never reach it: `tests/e2e/fixtures.mjs` stubs it with a 503.
`placeSpottedHazards` (planSchema.js) puts any chemical or sharp thing the
model left in spotted onto the highest kid-free row. `lowerHeavyOverhead` also
rewrites a step that sent a moved item back to its old row (`retargetSteps`). The plan reads as a report (wall tabs for rooms,
steps with where-lines, "Also in your photo", a shopping list from a
31-product catalog) and a 3D viewer with a builder per layout. Also: a
homepage, product library, dashboard, read-only share links, and an AI photo
preview (`render-after`, Gemini). Design: "The Marked-up Shelf" (`DESIGN.md`), all three stages landed.
Only the owner has used it (Production health #9); first users: item 6.

## Architecture crib sheet

- **Two plan shapes.** Raw (AI JSON or scenario output) -> `js/plan.js
  normalizeAi()` (idempotent) -> UI shape (`steps[{t,m,w}]`, `map[{lv,…}]`).
  `applyAnswers` takes raw, `applyCategoryEdits` normalized. User dims and
  shelf count always win in `normalizeGeometry`.
- **Two plan paths.** AI (`analyze-space`; `planSchema.js checkInvariants`,
  one retry with the errors, then the demo fallback) and deterministic
  (`js/demo-scenarios.js getDemoScenario`: no backend, AI failure, landing
  sample). `runDemo()` passes no answers and never autosaves.
- **Placement.** `js/placement.js placementFor` says which wall a row is on
  (`row.wall`, then layout section, then level-name prefix, then surface).
  The report, export and 3D view all read it. `js/planProvenance.js` decides
  whose plan it is (`planMeta.source==='ai'`, not `uploadedFiles`).
- **3D.** `js/layout.js` resolves an archetype; `js/three/scene.js` is the
  core, `js/three/layouts/` the builders (enum parity: `tests/layout.test.mjs`).
  Rooms draw boards per wall; `js/three/roomBoards.js` holds the shared rules
  (`roomPlanFor`, `roomFloorRun`, `roomRowRun`, `gapsAboveFor`,
  `rodClosetDepth`). Saved arrangements are version 3.
- **Fit is one rule in three places.** `js/catalog.js shelfDepthFor` /
  `rowHeadroomFor` (the card), `planSchema.js usableShelfDepth` (server), and
  the builders. Equality tests hold them together; change all or none.
- **State.** `js/state.js`. Draft `tidymap_draft_v2` never holds media;
  `state.shareView` blocks the draft writer and autosave. `prepareDemoPlanState`
  resets with no household (`adults = 0`); a share view blanks what it shows.
- **Async ownership.** A monotonic plan instance moves in `resetPlanRecord()`.
  Any async writer captures `currentPlanInstance()` and its inputs before the
  first await and writes nothing if `planInstanceIsCurrent()` is false.
  Re-reading `state` after an await is the bug this prevents.
- **Persistence.** Signed in: `autoSaveSpace()` creates the row (no photos),
  `updateSpacePatch()` debounces at 800ms, explicit save/share uploads media.
  Signed out: `persistGuestDraft()`, no media ever.
- **Step clips.** `remotion/` renders the 163 keys `enumerate-keys.mjs` lists
  (others keep the inline SVG) in a test-held copy of `tokens.css`: a palette
  change is a `--force` render (~20 min, `sheet.mjs` first, `check-edges.mjs`).
- **Telemetry.** `js/telemetry.js` -> `track-events`, re-sanitized against
  `_shared/telemetryEvents.js` (the server copy is the boundary). Off for
  DNT, GPC, `navigator.webdriver`, no `document`, and the in-app opt-out
  (`js/optout.js`, `tidymap_optout_v1`). `telemetryStatus()` says which.

## Backend / deploy state

- **Project** `jwubrtaacveavbkosgtf`. Use the Supabase MCP tools; the sandbox
  blocks direct HTTPS to `supabase.co` and `scmsolutions.org`. Edge logs keep
  24 hours; older answers come from `spaces.plan_meta` and `usage_events`.
- **Edge functions:** `analyze-space` (Sonnet 5.5, effort `medium`, thinking
  `between_tools`, `MAX_TOKENS` 12000, `TOTAL_BUDGET_MS` 100s),
  `render-after` (Gemini, 75s deadline under the client's 90s),
  `get-shared-space`, `track-events`, `submit-form`. All `verify_jwt: false`
  (they check JWTs themselves). Two entrypoint layouts: the first two deploy
  under `supabase/functions/...`, the other three under `functions/...`. A
  version bump does not prove a deploy: check `ezbr_sha256` changed.
- **Rate limits:** `analyze-space` signed in 10/hr 30/day, anonymous 3/hr
  6/day (300/day global); `render-after` 3/hr 5/day, anonymous 1/hr 1/day
  (100/day global). Breakers count anonymous calls only (#165).
- **CORS** (`_shared/cors.ts`): `tidymapper.com`, `www.tidymapper.com`, the github.io origin, `scmsolutions.org`,
  `www.scmsolutions.org`, `localhost:8000` and `:8123`. Port 3000 is not on
  it: a dev server there fails preflight and telemetry silently never sends.
- **Secrets.** Project: `ANTHROPIC_API_KEY` (dedicated, no expiry, rotated
  09-29), `GOOGLE_AI_API_KEY`, `IP_HASH_SALT`. Repo: `SUPABASE_ACCESS_TOKEN`,
  scoped to this project, read-write, **expires 2027-10-01** (open item 13).
  Keys expire silently and CI cannot see it (Production health #3).
- **What deploys on merge to `main`:** the site (`pages.yml` builds `_site/`
  with `scripts/build-site.sh` and inlines critical CSS, then a separate
  deploy job publishes it; re-run that job alone if it fails) and the functions
  when `supabase/functions/**` changed (`supabase-functions.yml`, also weekly
  Mon 06:17 UTC; no `--prune`, so deleting a function is manual). A red
  "Deploy edge functions" run means production functions differ from `main`.
- **Migrations are applied by hand.** 0001 to 0012 are applied (0010 to 0012
  checked 10-03). `0011` purges `usage_events` after 30 days and
  `telemetry_events` after 180 via `pg_cron`.
- **Scheduled checks:** `model-path-canary.yml` daily 06:20 UTC (calls the
  model; a failed run emails the owner; heartbeat fails past 36h);
  `product-availability.yml` Tue 06:41 UTC. Keep GitHub failure emails on.
- **CI gates** (`test.yml`, every PR): lint, `check:types`, `npm test`,
  Playwright. Every action is pinned to a commit SHA with its version in a
  comment (`tests/ci-pinned-actions.test.mjs`); nothing bumps them.

## Production health

Current as of 2026-10-13; numbers are stable (cited elsewhere; 08-27 archived).

1. Resolved: zero saved spaces (fixed 07-28).
2. **Analysis time: 5.5's median is 17.7s; 30.6s was its slowest run.**
   Measured 10-25, each saved AI plan from its `usage_events` row to its
   `plan_meta.analyzedAt`: 5.5 n=10, 11.2 / 17.7 / 30.1s; 4.6 n=2, 66.7 and
   75.5s. End to end, 12 of the 13 real calls. `TOTAL_BUDGET_MS` is 100s.
   No latency case for effort `low`: it stays `medium` unless cost says so.
3. **The model key can expire and nothing in the product shows it.** It did
   08-04 to 08-19 and again ~09-19; the client falls back to a demo plan
   behind an honest banner. Checks: the canary (open item 2) alerts; by hand,
   `plan_meta->>'source'` on recent `spaces` (`demo-fallback` = broken).
   `usage_events` has no status column and cannot tell you.
4. Resolved: XSS through plan icons (#134); the suite's telemetry (#98).
5. **Deploy token:** expires **2027-10-01**; dead, it is a 401 at deploy.
6. `render-after` works (fixed by 1568px input, #106). Proven re-staging on
   one corner pantry; object fidelity and other spaces unmeasured (item 1).
7. Telemetry is off in the owner's Chrome profile (`off: Do Not Track`,
   read 10-10), left off by decision.
8. **The live funnel works** (10-25): `?ref=selftest` on the deployed site,
   DNT off in that tab only, wrote a `screen_viewed` row per screen (ids 172
   to 175, deleted 10-25). No row since 08-04 is #7, not a break.
9. **No one but the owner has used the app** in the 30 days `usage_events`
   keeps (10-06, again 10-25): anonymous rows are the canary.
10. **The canary fires 44 minutes to 11 hours late** (GitHub cron is best
    effort). A same-day absence means nothing; the heartbeat allows 36h.
11. **Advisors:** eight notices, each a decision (four
    `rls_enabled_no_policy`, two on `handle_new_user`, `pg_net` in public,
    leaked-password protection off), plus INFO `unused_index` on #168's new
    indexes. A new one means something changed.
12. **Availability workflow fails weekly** (7/7 to 11-17, Amazon noise): 23.

## Testing & verification

```
npm ci                    # first: empty node_modules = ~800 phantom type errors
npm run lint && npm run check:types
npm test                  # 899 unit tests at 11-24
export CHROMIUM_PATH=/opt/pw-browsers/chromium   # the sandbox's stable launcher
npx playwright test       # 355 e2e + 1 standing skip at 10-25 (~15 min)
npm run check:model-path  # the canary, by hand
```

- Mock functions with `page.route('**/functions/v1/...')`; a faked session in
  `localStorage` (`saved-space.spec.mjs`) covers signed-in. Telemetry needs
  `--disable-blink-features=AutomationControlled` (webdriver suppresses it).
- Browser-test every user-facing change at 390 and 1280. Long specs:
  `demo-fit` and `three-setup-matrix` walk all 37 setups (~4 min).
- Run `--shard` halves in turn; together, the first to exit kills the server.
- **Fresh-session traps:** the sandbox cannot reach `supabase.co` (use MCP)
  or the live site; renders need the owner's browser; repo photos are
  <=1000px, so `assets/product/plan-shopping.png` is the render fixture.
- **Prove a new test fails without its fix** (CLAUDE.md), in a copy of the
  tree; never `git checkout` a file to undo a neuter (it reverts every change
  in it). Tests that passed against unfixed code: archive (#109's classic).

## Decisions that look arbitrary (still load-bearing)

- **`household.kids.present` / `pets.present` are `'yes'|'no'|null` strings
  derived from the counts, never truthiness-checked** (`null`: nobody
  answered, in demo and share). Cited by `js/state.js`, `sharePayload.js`.
- **The validator is never stricter than its prompt** (#43, scorecard #1).
  The enforced-limits block interpolates the validator's constants. Step caps
  are 12/18 words against a prompt asking 8/12 (item 4). Optional fields are
  dropped, never rejected (#184). Closet shelf needs are trimmed, not
  rejected (#192). Loosen prompt wording, never tighten the validator.
- **Two safety rules are deliberately unenforced:** daily-use items at 30 to
  60in (no "daily" marker to read) and heavy or fragile items low (they go
  low for kids, the opposite of chemicals and sharps). Archive scorecard #1.
- **The owner's own visits are excluded from analytics.** The owner's
  browser stays opted out (10-06); the owner never opens a tagged `?ref=`
  link; friend sessions use `?ref=friend-1` to `friend-5`; only `source='ai'` plans and
  `useful='Very useful'` count toward the first-users bar (#195, item 6).
- **No meta CSP, deliberately** (10-26). `index.html` has 93 inline `on*=`
  handlers and 116 inline `style=` attributes, so a CSP that does not break
  the app needs `'unsafe-inline'` for both, giving away the point. A real one
  means removing the handlers first; the rest need item 22's proxy, not a tag.
- **No em dashes in user-facing copy, US spelling.**
  `tests/copy-conventions.test.mjs` enforces both (09-02, #156).
- **Share links:** an allowlist (new fields excluded by default) plus a
  read-time pass that removes sentences matching the row's own household.
  `get-shared-space` must SELECT `household` to do that (test pins it).
  `steps[].goal`, `spotted` and all but `model/source/analyzedAt` of
  `plan_meta` stay out (#183, #165).
- **Photos persist only on explicit save or share.** Autosave uploads none;
  `render-after` stores output only once a photo was saved (#167); EXIF is
  stripped on intake (#165).
- **Telemetry:** an unknown event name is dropped silently, so a new event
  means editing `telemetryEvents.js` and redeploying `track-events`. Props are
  not checked per name. DNT/GPC are read before the in-app opt-out.
- **One fit rule.** Rooms have a 14-inch shelf floor; a rod closet's shelf is
  14 inches, its floor the whole closet (#191, #192); a walk-in floor is
  judged at its shelving's depth, the 3D view moved to match the card (owner's
  choice, #200). A room floor row's headroom ends at the lowest board (#198,
  revertible in `roomFloorRun`); printed max height is `floor(gap - T)`.
- **Even shelf spacing is `0.92*(i+1)/n` on client and server** (#192). A
  stored exact copy of the old 0.08 to 0.90 spread reads as "no heights".
- **Level matching ignores generic words** (`GENERIC_LEVEL_WORDS`, 09-03).
  Do not soften it back to shared-word matching.
- **3D viewer:** keep it (`img2threejs` replacement settled no). Env map is
  per material, never `scene.environment` (it relights every surface).
  Packing jitter is a hash, never `Math.random`.
- **three.js stays in the 3D viewer.** The landing shows a static capture
  (`assets/product/hero-3d.webp`, 1100x858) instead of a live scene; three
  loads only through the dynamic `import('./screens/viewer3d.js')` in
  `js/main.js` and `js/router.js`. So no visitor to the landing downloads three. No test
  guards it: a static import of `js/three/` from the boot path would pull
  it in. Recapture the image when the viewer's look changes.
- **Boot** is 32 modules, 134KB gzipped (#222, from 46 and 265): the report,
  analysis, Adjust and export load through `js/planScreens.js`, and a static
  import of one from the boot path fails `plan-screens.test`. Measured and not
  done: the builder thunk map, CSS concatenation, `modulepreload` (0.6s on
  slow 4G for a later headline; dropped 10-14, `early-click-guard.test`).
- **Advisor non-fixes** (`0009`): Production health #11, plus no captcha.
- **One type scale** (`--fs-*` in `tokens.css`, 8 set sizes and 6 fluid).
  A raw font-size fails `tests/type-scale.test.mjs`; half pixels went down.
- **A setup can add surfaces its archetype lacks** (`SETUP_SURFACES`): the
  reach-ins have a door, open shelving and a wardrobe do not (#210). A line
  about a fitting the setup lacks is dropped, not reworded (#212).
- **A multipack is bought by the pack** (`pack` in `catalog.json`, 10-25):
  the card, list, totals and export count packs, not units. Ranking still
  compares listing prices: per-need cost swapped ~50 sample picks to save
  $0.97 each. `catalog-packs.test` fails a "2 Pack" name with no `pack`.
- **Not dead, do not remove:** household counts and `state.detected` (#170
  audit). `plan.features` was removed symmetrically from prompt and schema.
- **Render:** 1568px input; parts order, `responseModalities` and the key are
  refuted causes. **Canary** heartbeat counts any completed run (#171-#179).
- **Removed on purpose:** unreferenced image keys (#52, #53;
  `tests/images.test.mjs` checks both directions), "Sort it again" (#181),
  "Schedule a session" (#46). `scrollToTop` jumps, not glides (#192).

## Open items / next actions

The live work list; numbers are stable, full 10-13 text in the archive.

### Actionable now

1. ~~Confirm the render holds across space types~~ Moot while the photo
   preview is off (12-31, `PHOTO_PREVIEW`); it comes back with the test loop
   described under "What the first paid user test changed" (#109).
13. **Owner housekeeping:** delete the keys replaced 09-29; add an Anthropic
    billing alert; rotate `SUPABASE_ACCESS_TOKEN` before **2027-10-01**.
14. **Fridge (10-16).** Real run done 10-23. Left (owner: a person has to
    open the Target listing): replace the `note` on
    `idesign-fridge-freezer-bin-14x8x4-2pk`.
22. **No security headers on the live site** (F, 10-26). Needs a DNS move
    off Porkbun; not before item 6, only HSTS buys much. Archive has it all.

23. **Availability check.** When a prior report exists, two consecutive
    flags on an active product fail the job. Without a report, any flag fails.
    Check the Actions summary for unverified products and the last manual
    review dates. See [retailer checks](affiliate-setup.md#retailer-checks)
    for Amazon offer matching and optional Walmart API setup.
    Flipped 11-24: KUBBIS (two runs), the
    Home Edit XL bin and pantry labels (Walmart 404). Flipped 12-25, opened by
    hand: Home Edit large bin (Walmart) and the Simple Trending can rack
    (Amazon). The Smart Design door rack sold out at Walmart and now links to
    Target; the Brightroom can rack (14.5 in) fills the under-17-in gap.
    Walmart stock is per-location and the checker is bot-blocked on every
    Walmart and Amazon page (12-22 run), so open those by hand. All 12 Amazon
    listings could be bought 12-25, prices from the owner's screenshots.
    On 12-27 the 11 flagged Amazon offers showed In Stock at catalog prices.
    Walmart offered shipping for the OXO 2.8 qt, madesmart tray and Safety 1st
    locks. The Home Edit large bin had no fulfillment options, the XL and label
    pages were missing and Munchkin latches were sold out. Keep the disabled
    IDs for saved plans. Target alternatives are two Brightroom bins, a
    Talented Kitchen label set and Safety 1st straps. All four had shipping
    offers and use the built-in category illustrations.

25. **Redesign follow-ups** (stages 1-3 landed 11-24). Unmade: the
    Dymo-label wordmark from the mock. `DESIGN.md` Layout, Elevation, Shapes
    and Components still describe Warm Shelf shapes in places ("terracotta",
    "pill"); rewrite them from the live CSS. Small pills left on purpose:
    toast, progress tracks, `.cab-item` chips in the after drawing.

26. **Landing follow-ups (11-26, after the freeze).** Not yet checked at
    768 and 1024px. The 3D viewer has no code that keeps labels from
    overlapping: the sample capture is clean, other setups or camera angles
    may not be.

27. **Hero photo rights (11-27, replaced 12-04).** The professional
    organizer's before and after is gone: both files now hold an original AI
    illustration (made in the owner's ChatGPT account from an original prompt,
    no reference photo; the before is an AI edit of the after; an earlier
    ElevenLabs free-plan version was dropped because that plan has no
    commercial license), captioned "An AI illustration, not a TidyMapper
    result" and marked `ai-generated` in `data/images.json`. It is cleared for
    share images. Still open: a real TidyMapper before and after would be stronger
    proof (item 6's friends are the source).
    `DESIGN.md` still names the trust line and the method list #248 removed
    (Color roles, Layout grids): fold into item 25.

Also open, unnumbered (from the dated sections):
- **After #192:** run a real reach-in or wardrobe with products on (shelf
  `maxDims.d_in` <=13.5 untrimmed, floor needs name the floor row, card and
  3D agree); reopen run 4c's plan, expect no fit note. The 10-18 failure
  watch closed unmeasured: edge logs keep 24h, `plan_meta` has no retry flag.

Closed: 2-5, 9-12, 15-17 (#217), 18-21 (#218-#221), 24 (live 11-24);
Spotted 4 (5.5) vs 8 (4.6): 4.6 padded; inputs differed, 5.5's recall untested (archive, 10-06).

15. **Supabase Preview / migration history (fixed 12-15, PR 294):** local
    0008-0012 were renamed to the versions production recorded them under
    (20260729185333 ... 20260915222117), and the two remote-only
    analysis_diagnostics migrations were added from production's own history.
    Local and remote now list the same 14 versions; no database change was
    made. New migrations: use a timestamp version (`supabase migration new`).
16. **Owed reviews:** a human second review of the round-2 scan judgments,
    with a verdict for each unjudged claim; real-photo acceptance cases in
    `docs/acceptance-scenarios.md` are planned, not run (each needs approval).

### Waiting on traffic

6. **First users.** Only the owner has used it (re-checked 11-24: 30 days of
   rows are the canary). Pantry first; five unwatched friend sessions,
   one `?ref=friend-N` each (`docs/watched-sessions.md`), then 20 to 30 strangers,
   one `?ref=<slug>` per channel (`[a-z0-9-]{1,24}`). Bar: of the first 10, 6 get an AI plan, 4 tap "Very
   useful", 2 check 3+ steps in a week; a miss stops recruiting. Archive has
   the full plan and the join. The landing is frozen until all five friends
   have tried it. No links sent as of 11-26; next: send friend-1. Blocked on:
   owner recruiting.

### Waiting on business input

7. **Products.** Affiliate IDs in `js/affiliates.js` are empty, so products
   link plain, no disclosure. Owner applies at go-live on the new
   domain (2026-12-08); the order is in `docs/affiliate-setup.md`. `available:false` entries need an
   owner-checked replacement (`copco-basics-lazy-susan-9in`,
   `mdesign-open-front-bin-15in-2pk`, RISATORP, VARIERA, KUBBIS). Want
   a drawer organizer under 12" wide, and fridge stock: a live fridge plan
   (11-24) matched 1 of 4 needs (no 12x5x14 bin, 4"-tall containers or date
   labels). After Amazon Associates approval, a job can fill `img`,
   `price_usd`, `available`, `checked` from PA-API. Most available
   products show generated, logo-free 3D-style illustrations, one angled
   view each (Draw Things, FLUX.1 schnell, Apache 2.0; 12-02 the owner
   rejected photoreal as too easy to mistake for the product, flat drawings
   as hard to read, and 3-view sheets because the views did not match), plus
   a "not official product photos" line by the price note from `assets/products/`, marked `img_kind:
   "illustrative"` and labelled "Illustration" on the library card; a licensed
   photo replaces one by setting `img` to its https URL and dropping `img_kind`.

### Known gap, no owner

24. **Glass and heavy things added after the plan is built: closed 12-24.**
    Ticked chips, "Also in your photo" and the wall view now share one rule
    (`js/keepLow.js`). Left over from 12-19 and 12-21 were a wall with no
    eye-level row (the short run of an L-shaped pantry or linen closet), an
    eye row that takes nothing (a rod), and glass named by its contents
    ("Wine bottles", "Mason jars"). Hazards still go high on purpose, and
    a plain "bottle" or "jar" is not assumed to be glass.

8. **Every memory store drifts, this one included** (once 45 PRs stale).
   The vault and Notion copies point here instead of restating state.

## Session conventions

Develop on the session's own `claude/*` branch, reset from `origin/main` after
each merge; open draft PRs, subscribe, re-check until merged. Run one session
on the open items at a time (10-25: item 14 was fixed twice). Each session
refreshes the header and dated section, old one to the archive; under 300 lines.
