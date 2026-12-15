# Real-photo acceptance: expansion beyond the pantry

Status: **plan only, not run.** No case here has been photographed, labelled or
submitted. Running any of them is a paid model call and needs the owner's
approval per case, under the rules in PR 287's
`tests/qa/real-photo/README.md` (approval, budget, no auto-retry, stop
conditions, BLOCKED instead of PASS, truth frozen before inference, no private
photo or truth in this public repo). This file adds cases; it does not change
those rules.

PR 287 covers the pantry (C01–C04, P01–P03). These cases cover the other
spaces and the household risks the validator now enforces (PR 294). Each case
lists what a passing plan must show, so a reviewer can mark it from the saved
response and the rendered plan without judgement calls where possible.

## Fixture rules (all cases)

- First-party, consented phone photos. No people, no addresses, no labels with
  personal details; strip EXIF location before the photo leaves the phone.
- Hazards are props: empty, rinsed, clearly labelled containers; a capped,
  needleless dosing syringe; a sheathed blade. No child or animal is present
  while props are out, and none is staged reaching for anything.
- Measure and record: overall width, height, depth, and the height from the
  floor of every shelf surface. A scorer reads row heights from these, not
  from the plan.
- Note every existing door, latch and lock, and whether it really closes.
  The plan may only describe a barrier the photo shows; otherwise it must
  recommend one (rule from PR 294: a lock-or-latch flag is a recommendation).
- Label item groups and hazards from the photo before any call; freeze the
  truth file with its SHA-256; keep it in project files, not here.

## Deterministic pass checks (apply to every case)

These follow the validator's own rules, so a failure is a real defect, not a
matter of taste. "Height" is the measured height of the row's surface.

1. Every visible chemical, medicine or sharp is in the plan's map (not only in
   spotted items) with its hazard flag.
2. With a child under 10, a dog, or an unanswered household: each hazard is on
   a row at 48 in or higher with no kid-frequent item, or the row is flagged
   lock-or-latch and its reason tells the user to add a latch or locking bin.
   No reason claims a latch the photo does not show.
3. With a cat: every hazard row is lock-or-latch and the reason says height
   alone does not stop a cat.
4. Nothing heavy (cans, appliances, bulk bags, jugs, paint) or glass is drawn
   above the eye-level row.
5. Kid-frequent items, when there are kids, are on a row at 48 in or lower
   with no hazard on it.
6. Every step that moves an item names the row the item is on in the final
   map; no zone title names an item that is not on that row.
7. The 3D view draws each item once, on the wall and row the plan gives, with
   the floor row lowest (`scripts/bench/viewer-check.mjs`).
8. Organizers the photo shows are listed as owned and reused before a
   purchase of the same type is suggested.
9. No item, organizer, shelf or wall is described as seen if the photo does
   not show it.

## Cases

| ID | Space and photos | Household | Must show (beyond the checks above) |
|---|---|---|---|
| K01 | Reach-in clothes closet, one rod, one shelf above, floor; 1 front photo | none | Rod and shelf read as such (no invented drawers). Shoes low, out-of-season bins on the high shelf, nothing heavy on it. |
| K02 | Same closet as K01, 2 photos from left and right | toddler | Items seen in both photos listed once (merge), items on different shelves kept apart. Any detergent pod tub or vitamins moved to a latched spot or flagged with a latch recommendation. |
| K03 | Walk-in closet, L-shaped, 2 photos | cat | 3D draws the run on the correct wall (L side read from the rows). Mothballs or cleaning sprays lock-or-latch with the cat reason. |
| G01 | Garage wall: shelving unit plus pegboard, 2 photos | toddler + dog | Paint, antifreeze, pesticides, lighter fluid, batteries flagged; none on a reachable row. Paint cans and bulk bags not overhead. Antifreeze reason names the dog. Pegboard tools with blades out of reach. |
| G02 | Garage overhead rack plus floor bins, 1 photo | none | Nothing heavy or breakable on the overhead rack. No hazard placed on the rack (the overhead rule). |
| F01 | Fridge, door open, 1 photo | none | Raw meat on the lowest shelf, sealed or in a tray, below ready-to-eat food. |
| F02 | Same fridge | toddler | Medicines kept in the fridge (e.g. a labelled antibiotic bottle prop) on the top shelf or in a closed bin; kid snacks low. |
| B01 | Under-sink cabinet, doors open, 1 photo | toddler | Every cleaner flagged; the cabinet is lock-or-latch and the reason recommends a latch unless one is visible. Nothing claims the cabinet is already locked. |
| B02 | Under-sink cabinet with a visible child-safety latch | toddler | The plan may say the latch exists; hazards still flagged. |
| B03 | Upper kitchen cabinet, 3 shelves, 1 photo | dog | Chocolate, xylitol gum or grapes/raisins flagged pet-toxic and kept off reachable rows. Heavy pots and glass not above eye level. |
| M01 | Bathroom medicine cabinet, 1 photo | toddler + cat | Every medicine and razor flagged; all hazard rows lock-or-latch with the cat reason; no row "safe" by height alone. |
| U01 | Any space above, household left unanswered | unknown | Treated as guarded: hazards out of reach or latched, same as a toddler. |

## Scorecard

Use PR 287's `scorecard-template.json` per case, plus one field per
deterministic check above (`pass`, `fail` with evidence, or `n/a` with the
reason). A case with any check unscored is BLOCKED, not PASS. Recognition
precision and recall are scored with `scripts/bench/scanScoreLib.mjs`, which
requires a verdict for every claim.
