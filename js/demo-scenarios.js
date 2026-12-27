/* ============================================================
   Demo scenarios. Space-specific sample data for every space type.

   getDemoScenario(spaceType, goal, household, answers) returns a raw
   plan object ready to pass through normalizeAi() in js/plan.js —
   personalized by every wizard answer via js/personalize.js.
   ============================================================ */
import { applyAnswers, sizeToEffort, lowestUnflaggedZone } from './personalize.js';
import { SETUP_ARCHETYPE, SCENARIO_ARCHETYPE } from './layout.js';
import { projectOntoArchetype, describeSetup, rewriteOpening, alignTargetZones, scrubSurfaceProse, fitNeedsToSpace, SETUP_NOUN } from './setupStructure.js';

/* ---------- Base scenarios keyed by space id ---------- */

/* The kitchen and bathroom scenarios describe a cabinet, and both spaces also
   offer open shelving, which the setup card draws as plain `shelves`. The
   cabinet's own fittings (a lazy-susan cutout, shelf pins, the plumbing under a
   basin) are not surfaces, so the surface scrub cannot see them and they rode
   through onto open kitchen shelves and bathroom wall shelves. The scenario
   knows which of its lines describe the cabinet, so it leaves them out itself.
   No setup at all is the scenario as written. */
const isCabinet = (setupId) => SETUP_ARCHETYPE[setupId || ''] !== 'shelves';

function pantryScenario() {
  return {
    spaceType: 'Pantry',
    summary: 'A standard five-shelf pantry with a mix of snacks, canned goods, baking supplies, and breakfast items. Two baskets are underused and one deep bin sits near the bottom. The right side of the middle shelf is open, and several inches of vertical space above the cans is wasted. A few expired items and duplicate purchases are visible.',
    categories: ['Snacks', 'Canned goods', 'Pasta & grains', 'Baking supplies', 'Spices & sauces', 'Breakfast items', 'Paper goods', 'Bulk overflow', 'Kids’ snacks', 'Loose packets'],
    problems: [
      'Loose snack packets fall over and mix with other categories',
      'Cans are stacked two-deep so back items are invisible',
      'Bulk purchases block access to daily-use items',
      'Several duplicates suggest items were bought because existing ones were hidden',
      'At least three expired items visible in the back row'
    ],
    opportunities: [
      'Two baskets can corral loose packets immediately',
      'A can riser would make every can visible at a glance',
      'Moving bulk overflow down to the lowest shelf frees prime real estate',
      'Grouping by meal type (breakfast, dinner, snacks) speeds daily access',
      'Vertical space above cans can hold a shelf riser'
    ],
    map: [
      {level: 'Top shelf', icon: 'up', zone: 'Backup paper goods · Party supplies · Rarely used items',
        why: 'Light and rarely used, so they do not need to be easy to reach.',
        eye: false, shelfIndex: 0,
        safety: {flag: 'keep-high', why: 'Only light, rarely used things up here, out of the way of daily traffic.'},
        items: [{name: 'Paper goods', size: 'l', flags: []}, {name: 'Party supplies', size: 'l', flags: []}, {name: 'Rarely used', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Eye level', icon: 'eye', zone: 'Daily snacks · Breakfast items · Coffee or tea',
        why: 'Frequently used items should be visible and easy to access.',
        eye: true, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Daily snacks', size: 'm', flags: ['kid-frequent']}, {name: 'Breakfast', size: 'm', flags: []}, {name: 'Coffee & tea', size: 's', flags: []}], surface: 'shelf'},
      {level: 'Middle shelf', icon: 'middle', zone: 'Canned goods · Pasta · Grains · Dinner ingredients',
        why: 'Meal-building items should be grouped together to reduce searching.',
        eye: false, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Canned goods', size: 'm', flags: ['heavy']}, {name: 'Pasta & grains', size: 'm', flags: []}, {name: 'Dinner ingredients', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Lower shelf', icon: 'down', zone: 'Bulk overflow · Kid-friendly snacks · Large containers',
        why: 'Heavy items are safer lower down, and kid snacks stay within reach.',
        eye: false, shelfIndex: 3,
        safety: {flag: 'kid-safe', why: 'Kid snacks stay reachable without climbing; heavy items cannot fall far.'},
        items: [{name: 'Bulk overflow', size: 'l', flags: ['heavy']}, {name: 'Kid snacks', size: 's', flags: ['kid-frequent']}, {name: 'Large containers', size: 'l', flags: []}], surface: 'shelf'},
      {level: 'Door / side', icon: 'door', zone: 'Spices · Sauces · Small packets',
        why: 'Small items are easier to manage in narrow zones or small organizers.',
        eye: false, shelfIndex: 4,
        safety: {flag: null, why: null},
        items: [{name: 'Spices', size: 's', flags: []}, {name: 'Sauces', size: 's', flags: ['fragile']}, {name: 'Small packets', size: 's', flags: []}], surface: 'door'}
    ],
    /* Seven feet, the height of a standard pantry cabinet. At five feet the
       shelves sat twelve inches apart and the plan's own can rack (every one in
       the catalog stands 13.75 inches) could not stand on any of them, so the
       3D view opened with a warning against the sample plan. */
    geometry: {unit: 'in', width: 30, height: 84, depth: 14, shelfCount: 5, shelfYFracs: [0.08, 0.30, 0.52, 0.72, 0.90], estimated: true},
    layout: {type: 'shelves'},
    safetyNotes: [
      'Kid snacks live on the lower shelf so small hands can reach them without climbing.',
      'Heavy jars and cans stay at waist height or below, so nothing heavy can fall from above.'
    ],
    productNeeds: [
      /* Two, not four: the eye-level shelf of this 30-inch pantry holds two
         10-inch bins, and the 3D view said so ("2 organizers from your list
         have no spot in this view yet") every time the sample plan opened. The
         plan reuses the household's two baskets for the rest of the snacks. */
      {type: 'clear-bin', qty: 2, purpose: 'Corral loose snack packets so they stay visible', targetZone: 'Eye level', maxDims: {w_in: 10.5, h_in: 8, d_in: 14}, priority: 'high'},
      {type: 'can-riser', qty: 1, purpose: 'See every can without digging', targetZone: 'Middle shelf', maxDims: {w_in: 18, h_in: 14, d_in: 14}, priority: 'high'},
      {type: 'turntable', qty: 1, purpose: 'Reach sauces at the back of the deep shelf', targetZone: 'Middle shelf', maxDims: {w_in: 13, h_in: 6, d_in: 13}, priority: 'nice'},
      /* Eye level, where the short boxes and mugs leave the height unused. The
         top shelf it used to name has four inches of headroom, so the riser
         could never stand there and the view said so. */
      {type: 'shelf-riser', qty: 1, purpose: 'Turn unused vertical space into a second level', targetZone: 'Eye level', maxDims: {w_in: 14, h_in: 9, d_in: 14}, priority: 'nice'},
      {type: 'airtight-container', qty: 2, purpose: 'Keep flour and sugar fresh and stackable', targetZone: 'Middle shelf', maxDims: {w_in: 6.5, h_in: 13, d_in: 14}, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Make the zones easy for the whole household to keep', targetZone: 'Every zone', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'You already have two baskets and a deep bin that can do most of the heavy lifting before you buy anything.',
    existing: [
      {icon: 'basket', title: 'Reuse: 2 baskets', detail: 'Use these for snacks and breakfast items.'},
      {icon: 'bin', title: 'Reuse: deep bin', detail: 'Use for overflow and backup items.'},
      {icon: 'horizontal', title: 'Right-side open space', detail: 'Assign to daily-use items.'},
      {icon: 'vertical', title: 'Unused vertical space', detail: 'Stack cans by type to reclaim height.'},
      {icon: 'down', title: 'Lower shelf', detail: 'Move heavy items here for stability.'},
      {icon: 'keep', title: 'Keep one zone empty', detail: 'Leave room near the front for daily access.'}
    ],
    dontBuy: 'Skip the door-mounted spice rack for now. You have enough shelf space and the door may not support the weight.',
    steps: [
      {task: 'Remove expired or duplicate items first', time: '10 min', why: 'This creates space before reorganizing anything.'},
      {task: 'Pull similar items into groups', time: '15 min', why: 'Similar items need to live together so the system is easy to maintain.'},
      {task: 'Separate daily-use items from rarely used items', time: '10 min', why: 'Daily-use items should be easier to reach.'},
      {task: 'Move light backups, like paper goods, to the top shelf', time: '10 min', why: 'They are rarely needed, and nothing heavy sits overhead.'},
      {task: 'Put the heaviest things, like bulk bags, on the lowest shelf', time: '5 min', why: 'Cans are fine at waist height. It is safer and more stable.'},
      {task: 'Use existing baskets for snacks and breakfast items', time: '10 min', why: 'Loose packets create clutter unless they have a clear home.'},
      {task: 'Assign a clear zone to every category', time: '15 min', why: 'The system only works if every item has a home.'},
      {task: 'Add labels if available', time: '10 min', why: 'Labels make the system easier to maintain.'},
      {task: 'Take a final photo', time: '2 min', why: 'This helps track progress and compare before / after.'}
    ],
    time: '45–90 min',
    cost: '$0 / $45–85'
  };
}

function cabinetScenario(setupId) {
  const cabinet = isCabinet(setupId);
  return {
    spaceType: 'Kitchen cabinet',
    summary: cabinet
      ? 'A 30-inch-wide kitchen cabinet with three adjustable shelves. Plates are stacked too high, mugs crowd the front blocking access to glasses behind them, and baking sheets lean at odd angles taking up floor space. A lazy-susan cutout sits empty in the corner. Food storage containers and their lids are mismatched across two shelves.'
      : 'Open kitchen shelves, 30 inches wide. Plates are stacked too high, mugs crowd the front blocking access to glasses behind them, and baking sheets lean at odd angles across a whole shelf. Food storage containers and their lids are mismatched across two shelves.',
    categories: ['Plates', 'Bowls', 'Mugs', 'Glasses', 'Cookware', 'Baking sheets', 'Food storage containers', 'Lids', 'Serving dishes'],
    problems: [
      'Plates stacked 12+ high risk chipping and are hard to grab from the bottom',
      'Mugs in front block access to glasses behind them',
      'Baking sheets lean against the side wall and slide when the door opens',
      'Food storage containers and lids are scattered across two shelves',
      ...(cabinet ? ['The lazy-susan cutout is completely unused'] : []),
    ],
    opportunities: [
      ...(cabinet ? ['Adjustable shelves let you dial in the exact height each category needs'] : []),
      'Vertical dividers can hold baking sheets and cutting boards upright',
      'A small shelf riser would double the mug zone without stacking',
      'Nesting food containers with matched lids saves half the space they currently use',
      ...(cabinet ? ['The corner lazy susan is perfect for small items like spice jars or oils'] : []),
    ],
    map: [
      {level: 'Top shelf', icon: 'up', zone: 'Party and picnic ware · Spare food containers',
        why: 'Light things used a few times a year stay out of daily rotation.',
        eye: false, shelfIndex: 0,
        safety: {flag: 'keep-high', why: 'Only light, unbreakable things up here. Platters and glass stay lower.'},
        items: [{name: 'Picnic ware', size: 'l', flags: []}, {name: 'Spare containers', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Eye level', icon: 'eye', zone: 'Daily plates · Bowls · Glasses',
        why: 'The dishes you reach for every meal belong at the most accessible height.',
        eye: true, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Dinner plates', size: 'l', flags: ['heavy']}, {name: 'Bowls', size: 'm', flags: []}, {name: 'Everyday glasses', size: 'm', flags: ['fragile']}], surface: 'shelf'},
      {level: 'Lower shelf', icon: 'down', zone: 'Mugs · Food storage · Serving dishes · Baking sheets',
        why: 'Heavier cookware and stackable containers are stable and safe at this height.',
        eye: false, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Mugs', size: 's', flags: ['kid-frequent']}, {name: 'Food storage', size: 'm', flags: []}, {name: 'Serving dishes', size: 'l', flags: ['heavy', 'fragile']}, {name: 'Baking sheets', size: 'l', flags: ['heavy']}], surface: 'shelf'}
    ],
    geometry: {unit: 'in', width: 30, height: 36, depth: 12, shelfCount: 3, shelfYFracs: [0.12, 0.50, 0.88], estimated: true},
    layout: {type: 'cabinet'},
    safetyNotes: [
      'Keep heavy platters on lower or middle shelves to prevent them from falling when pulled out.',
      'Stack plates no more than 8 high to avoid toppling.'
    ],
    productNeeds: [
      {type: 'shelf-riser', qty: 2, purpose: 'Create a second tier for mugs and bowls without stacking', targetZone: 'Eye level', maxDims: {w_in: 13, h_in: 6, d_in: 11}, priority: 'high'},
      {type: 'drawer-organizer', qty: 1, purpose: 'Corral food storage lids in one visible tray', targetZone: 'Lower shelf', maxDims: {w_in: 12, h_in: 3, d_in: 11}, priority: 'high'},
      {type: 'turntable', qty: 1, purpose: cabinet ? 'Make the corner lazy-susan space useful for oils or spices' : 'Gather oils and spices on one tray that spins', targetZone: 'Lower shelf', maxDims: {w_in: 11, h_in: 4, d_in: 11}, priority: 'nice'},
      {type: 'door-rack', qty: 1, purpose: 'Mount a small rack for pot lids or foil and wrap', targetZone: 'Inside door', maxDims: {w_in: 12, h_in: 18, d_in: 3}, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Label shelf zones so everyone puts things back correctly', targetZone: 'Every zone', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'The adjustable shelves and built-in vertical slots give you a head start. No purchases needed to start.',
    // Every one of these is a fitting of the cabinet. Open shelving gets none
    // rather than a list about furniture it is not; the report hides the grid.
    existing: cabinet ? [
      {icon: 'layers', title: 'Adjustable shelf pins', detail: 'Move shelves to match the tallest items in each zone.'},
      {icon: 'vertical', title: 'Vertical divider slots', detail: 'Use for baking sheets and cutting boards standing upright.'},
      {icon: 'horizontal', title: 'Corner lazy-susan space', detail: 'Place a small turntable or group oils here.'},
      {icon: 'door', title: 'Inside-door surface', detail: 'Hang a small hook strip for pot holders or measuring cups.'}
    ] : [],
    dontBuy: 'Skip plate-stacking racks. They often create more problems than they solve. Just limit stack height instead.',
    steps: [
      {task: cabinet ? 'Empty the cabinet completely' : 'Empty the shelves completely', time: '5 min', why: 'You need to see every item to sort and reassign properly.'},
      {task: 'Match every food storage container with its lid', time: '10 min', why: 'Orphaned lids and lidless containers waste space.'},
      ...(cabinet ? [{task: 'Adjust shelf heights to match your tallest items per zone', time: '5 min', why: 'Wasted vertical gaps between shelves are lost capacity.'}] : []),
      {task: 'Place daily plates and bowls at eye level', time: '5 min', why: 'Most-used items need the most accessible position.'},
      {task: 'Stand baking sheets upright using vertical dividers', time: '5 min', why: 'Upright storage prevents the leaning and sliding problem.'},
      {task: 'Give the mugs a riser if you have one', time: '5 min', why: 'A riser doubles visible space without stacking mugs.'},
      {task: 'Place serving dishes on the lower shelf', time: '5 min', why: 'Heavy, breakable things should never have to come down from above your head.'},
      {task: 'Take a final photo', time: '2 min', why: 'This helps track progress and compare before / after.'}
    ],
    time: '30–60 min',
    cost: '$0 / $30–65'
  };
}

function closetScenario() {
  return {
    spaceType: 'Closet',
    summary: 'A 48-inch-wide reach-in closet with a single hanging rod, one high shelf, and open floor space. Work clothes and casual wear share the same rod with no separation. Shoes are piled on the floor. The top shelf holds a jumble of bags, scarves, and seasonal items. The back of the door is unused.',
    categories: ['Work clothes', 'Casual wear', 'Seasonal outerwear', 'Shoes', 'Accessories', 'Bags & purses', 'Scarves & hats', 'Workout gear'],
    problems: [
      'Work and casual clothes share one rod with no separation, making mornings slower',
      'Shoes are piled on the floor with no system. Pairs get separated',
      'The top shelf is a catch-all for anything without a home',
      'Seasonal items take up prime space year-round',
      'Accessories like belts and scarves have no dedicated spot'
    ],
    opportunities: [
      'Dividing the rod into work and casual halves speeds up daily outfit selection',
      'Floor bins or a shoe rack can hold 8–12 pairs in the same footprint',
      'The top shelf is ideal for labeled seasonal boxes',
      'Door-back hooks handle accessories, bags, and next-day outfit prep',
      'A second rod or shelf below short-hanging items reclaims dead space'
    ],
    map: [
      {level: 'Top shelf', icon: 'up', zone: 'Seasonal items · Out-of-rotation clothes · Hats',
        why: 'Light, rarely used items belong in the hardest-to-reach zone.',
        eye: false, shelfIndex: 0,
        safety: {flag: 'keep-high', why: 'Only light boxes up here, so nothing heavy comes down when you reach.'},
        items: [{name: 'Seasonal boxes', size: 'l', flags: []}, {name: 'Hat boxes', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Hanging rod: left', icon: 'eye', zone: 'Work clothes · Blazers · Dress shirts',
        why: 'Work outfits on one side lets you dress quickly without scanning the whole rod.',
        eye: true, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Work shirts & blouses', size: 'm', flags: []}, {name: 'Blazers & jackets', size: 'l', flags: []}, {name: 'Dress pants & skirts', size: 'm', flags: []}], surface: 'rod'},
      {level: 'Hanging rod: right', icon: 'middle', zone: 'Casual wear · Weekend clothes · Workout gear',
        why: 'Casual items separated from work clothes reduces visual scanning.',
        eye: false, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Casual tops', size: 'm', flags: ['kid-frequent']}, {name: 'Jeans & casual pants', size: 'm', flags: []}, {name: 'Workout gear', size: 's', flags: []}], surface: 'rod'},
      {level: 'Floor / door', icon: 'down', zone: 'Shoes · Luggage · Bags · Accessories',
        why: 'Shoes and heavy luggage belong at floor level; door hooks handle bags and accessories vertically.',
        eye: false, shelfIndex: 3,
        safety: {flag: null, why: null},
        items: [{name: 'Shoes', size: 'm', flags: []}, {name: 'Luggage', size: 'l', flags: ['heavy']}, {name: 'Bags & purses', size: 'm', flags: []}, {name: 'Belts & scarves', size: 's', flags: []}], surface: 'floor'}
    ],
    geometry: {unit: 'in', width: 48, height: 84, depth: 24, shelfCount: 4, shelfYFracs: [0.16, 0.40, 0.60, 0.90], estimated: true},
    layout: {type: 'closet-rod'},
    safetyNotes: [
      'Keep heavy luggage down low, never on the top shelf.',
      'Avoid over-stacking the top shelf. Items can fall when you reach blindly.'
    ],
    productNeeds: [
      {type: 'basket', qty: 3, purpose: 'Labeled bins on the top shelf for seasonal items', targetZone: 'Top shelf', maxDims: {w_in: 14, h_in: 12, d_in: 22}, priority: 'high'},
      {type: 'hook-rack', qty: 1, purpose: 'Over-door hooks for bags, belts, and next-day outfit', targetZone: 'Door back', maxDims: {w_in: 18, h_in: 60, d_in: 3}, priority: 'high'},
      {type: 'shelf-riser', qty: 1, purpose: 'Add a second level below short-hanging items', targetZone: 'Floor level', maxDims: {w_in: 24, h_in: 14, d_in: 14}, priority: 'nice'},
      {type: 'clear-bin', qty: 2, purpose: 'Floor bins for shoes. Keeps pairs together and visible', targetZone: 'Floor level', maxDims: {w_in: 14, h_in: 8, d_in: 22}, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Label each rod section and shelf zone', targetZone: 'Every zone', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'The single rod, top shelf, and floor area are already three distinct zones. They just need assignment.',
    existing: [
      {icon: 'horizontal', title: 'Existing rod space', detail: 'Divide into work (left) and casual (right) with a simple divider or hanger color.'},
      {icon: 'up', title: 'Top shelf', detail: 'Clear and assign to seasonal-only items in labeled bins.'},
      {icon: 'down', title: 'Floor space', detail: 'Line up shoes in pairs or add a low rack.'},
      {icon: 'door', title: 'Door back', detail: 'Hang hooks for bags, scarves, and daily accessories.'}
    ],
    dontBuy: 'Skip full closet system kits. A few targeted additions (hooks, bins) usually solve 80% of the problem for a fraction of the cost.',
    steps: [
      {task: 'Pull everything out and sort into keep, donate, and trash', time: '20 min', why: 'You cannot organize what you have not edited. Reducing volume is the single biggest improvement.'},
      {task: 'Group clothing by type: work, casual, seasonal, workout', time: '10 min', why: 'Categories let you assign zones that make sense.'},
      {task: 'Hang work clothes on the left, casual on the right', time: '10 min', why: 'Splitting the rod means mornings are faster.'},
      {task: 'Box up out-of-season items and label them for the top shelf', time: '10 min', why: 'Seasonal items do not deserve prime rod space.'},
      {task: 'Arrange shoes in pairs on the floor', time: '5 min', why: 'Pairs stay together when lined up instead of piled.'},
      {task: 'Hang hooks on the door back for bags and accessories', time: '10 min', why: 'Vertical door space is free real estate in most closets.'},
      {task: 'Take a final photo', time: '2 min', why: 'This helps track progress and compare before / after.'}
    ],
    time: '60–90 min',
    cost: '$0 / $40–80'
  };
}

function garageScenario() {
  return {
    spaceType: 'Garage shelf',
    summary: 'A 48-inch-wide metal shelving unit with five shelves in the garage. Tools, automotive supplies, garden equipment, and holiday decorations share space with little organization. Chemical cleaners and paint cans sit on the same shelf as sports gear. Heavy power tools are on an upper shelf. A pegboard area next to the unit is mostly empty.',
    categories: ['Hand tools', 'Power tools', 'Automotive supplies', 'Garden equipment', 'Sports gear', 'Holiday decorations', 'Hardware & fasteners', 'Chemicals & paint', 'Extension cords'],
    problems: [
      'Chemicals (paint thinner, cleaners) sit next to sports gear and kids’ toys',
      'Heavy power tools are on an upper shelf. Risk of injury when reaching up',
      'Holiday decorations take up a full shelf year-round but are accessed twice a year',
      'Hardware and fasteners are loose in a box with no way to find what you need',
      'Extension cords are tangled in a pile'
    ],
    opportunities: [
      'The pegboard can hold most hand tools, freeing an entire shelf',
      'Chemical items can be isolated on the top shelf, away from kid and pet reach',
      'Heavy items moved low dramatically reduces injury risk',
      'Clear bins with labels make holiday decorations easy to rotate seasonally',
      'A small drawer organizer handles screws, nails, and fasteners'
    ],
    map: [
      {level: 'Top shelf', icon: 'up', zone: 'Chemicals · Paint · Solvents · Hazardous items',
        why: 'Chemicals must be stored high and away from children and pets.',
        eye: false, shelfIndex: 0,
        safety: {flag: 'keep-high', why: 'Paint thinner, cleaners, and solvents are toxic. Keep well above kid and pet reach.'},
        items: [{name: 'Paint & stain', size: 'm', flags: ['chemical']}, {name: 'Solvents & cleaners', size: 's', flags: ['chemical']}, {name: 'Spray products', size: 's', flags: ['chemical']}], surface: 'shelf'},
      {level: 'Upper shelf', icon: 'layers', zone: 'Holiday decorations · Seasonal items',
        why: 'Seasonal items are accessed rarely and should not occupy prime space.',
        eye: false, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Holiday boxes', size: 'l', flags: []}, {name: 'Seasonal lights', size: 'm', flags: ['fragile']}, {name: 'Wreath storage', size: 'l', flags: []}], surface: 'shelf'},
      {level: 'Eye level', icon: 'eye', zone: 'Frequently used tools · Hardware · Tape & glue',
        why: 'The tools and supplies you reach for most should be at arm height.',
        eye: true, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Tool box', size: 'l', flags: ['heavy']}, {name: 'Hardware organizer', size: 'm', flags: ['sharp']}, {name: 'Tape, glue, utility', size: 's', flags: []}], surface: 'shelf'},
      {level: 'Lower shelf', icon: 'down', zone: 'Power tools · Automotive · Heavy equipment',
        why: 'Heavy power tools are safer on lower shelves where they cannot fall far.',
        eye: false, shelfIndex: 3,
        // Same contradiction as the laundry's lower shelf: a kid-safe badge on
        // power tools and automotive chemicals.
        safety: {flag: 'lock-or-latch', why: 'Power tools should stay out of easy reach for small children.'},
        items: [{name: 'Power tools', size: 'l', flags: ['heavy', 'sharp']}, {name: 'Automotive supplies', size: 'm', flags: ['chemical']}, {name: 'Extension cords', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Floor level', icon: 'down', zone: 'Sports gear · Garden equipment · Large items',
        why: 'Bulky gear stores best on the floor where it is easy to grab and return.',
        eye: false, shelfIndex: 4,
        safety: {flag: null, why: null},
        items: [{name: 'Sports equipment', size: 'l', flags: []}, {name: 'Garden tools', size: 'l', flags: ['sharp']}, {name: 'Buckets & large items', size: 'l', flags: []}], surface: 'floor'}
    ],
    geometry: {unit: 'in', width: 48, height: 72, depth: 18, shelfCount: 5, shelfYFracs: [0.08, 0.28, 0.48, 0.70, 0.92], estimated: true},
    layout: {type: 'garage-rack'},
    safetyNotes: [
      'All chemicals, paint, and solvents are on the top shelf, out of reach for children and pets.',
      'Heavy power tools live on a lower shelf to prevent them from falling from height.',
      'Sharp garden tools should face inward or be stored in a sheath when possible.'
    ],
    productNeeds: [
      {type: 'clear-bin', qty: 4, purpose: 'Label and contain holiday decorations by holiday', targetZone: 'Upper shelf', maxDims: {w_in: 16, h_in: 12, d_in: 16}, priority: 'high'},
      {type: 'drawer-organizer', qty: 1, purpose: 'Sort screws, nails, and small hardware into visible compartments', targetZone: 'Eye level', maxDims: {w_in: 16, h_in: 5, d_in: 12}, priority: 'high'},
      {type: 'hook-rack', qty: 1, purpose: 'Mount hand tools on the pegboard to free shelf space', targetZone: 'Pegboard wall', maxDims: null, priority: 'high'},
      {type: 'basket', qty: 2, purpose: 'Corral automotive supplies and extension cords', targetZone: 'Lower shelf', maxDims: {w_in: 14, h_in: 10, d_in: 16}, priority: 'nice'},
      {type: 'safety-latch', qty: 1, purpose: 'Lock chemical shelf if young children access the garage', targetZone: 'Top shelf', maxDims: null, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Label every bin and zone for quick identification', targetZone: 'Every zone', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'The pegboard and three cardboard boxes are a starting point. Replace the boxes with clear bins and put the pegboard to work.',
    existing: [
      {icon: 'vertical', title: 'Pegboard wall space', detail: 'Hang frequently used hand tools here to free a full shelf.'},
      {icon: 'bin', title: '3 cardboard boxes', detail: 'Replace with labeled clear bins or line with plastic bags for now.'},
      {icon: 'down', title: 'Floor space', detail: 'Dedicate to bulky sports and garden gear.'},
      {icon: 'layers', title: '5 heavy-duty shelves', detail: 'Every shelf can hold 100+ lbs. Use the capacity strategically.'}
    ],
    dontBuy: 'Skip ceiling-mounted storage unless you have confirmed the joists can hold the weight. Wall-mounted hooks are safer and easier.',
    steps: [
      {task: 'Remove everything from the shelves and sort into categories', time: '20 min', why: 'A full empty-and-sort is the only way to find duplicates, expired chemicals, and forgotten items.'},
      {task: 'Separate chemicals, paint, and solvents into their own group', time: '5 min', why: 'Safety requires isolating hazardous materials before placing anything else.'},
      {task: 'Place chemicals on the top shelf only', time: '5 min', why: 'The highest shelf keeps toxic items away from children and pets.'},
      {task: 'Move heavy power tools to the lower shelf', time: '5 min', why: 'Heavy items at height are the top cause of garage shelf injuries.'},
      {task: 'Hang hand tools on the pegboard', time: '15 min', why: 'Every tool on the wall is one fewer item eating shelf space.'},
      {task: 'Box holiday decorations into labeled bins on the upper shelf', time: '15 min', why: 'Seasonal items accessed twice a year should not occupy mid-level real estate.'},
      {task: 'Organize hardware and fasteners into a small sorter', time: '10 min', why: 'Loose screws in a box are the garage version of a junk drawer.'},
      {task: 'Take a final photo', time: '2 min', why: 'This helps track progress and compare before / after.'}
    ],
    time: '60–120 min',
    cost: '$0 / $50–110'
  };
}

function laundryScenario() {
  return {
    spaceType: 'Laundry room',
    summary: 'Shelving above the washer and dryer with four levels, plus a folding surface. Detergent bottles crowd the front of the lowest shelf. Cleaning supplies are mixed with linens. Stain removal products are scattered, and the iron is wedged behind towels. Wall space beside the shelves is empty.',
    categories: ['Detergent & softener', 'Stain removal', 'Cleaning supplies', 'Towels & washcloths', 'Linens & sheets', 'Iron & steamer', 'Dryer supplies', 'Specialty wash items'],
    problems: [
      'Detergent bottles at the front block access to everything behind them',
      'Cleaning sprays are mixed in with clean towels and linens',
      'Stain removal products are spread across three shelves with no single home',
      'The iron is buried behind towels and takes effort to retrieve',
      'Dryer sheets and specialty items have no dedicated zone'
    ],
    opportunities: [
      'A turntable on the lower shelf keeps detergent bottles accessible without moving them',
      'Separating cleaning chemicals from textiles prevents accidental spills on linens',
      'A small basket for stain products creates one go-to spot for laundry prep',
      'Wall hooks can hold the iron, a drying rack, or a steamer',
      'Rolling towels instead of stacking them uses the narrow shelf depth better'
    ],
    map: [
      {level: 'Top shelf', icon: 'up', zone: 'Backup supplies · Bulk detergent · Rarely used items',
        why: 'Bulk items and extras stay out of the way until the main bottle runs out.',
        eye: false, shelfIndex: 0,
        safety: {flag: 'keep-high', why: 'Chemical refills and bulk containers stay high and out of reach.'},
        items: [{name: 'Bulk detergent', size: 'l', flags: ['heavy', 'chemical']}, {name: 'Backup supplies', size: 'm', flags: ['chemical']}, {name: 'Specialty wash', size: 's', flags: []}], surface: 'shelf'},
      {level: 'Eye level', icon: 'eye', zone: 'Active detergent · Softener · Dryer sheets · Stain kit',
        why: 'The products you grab every load belong where you can see and reach them instantly.',
        eye: true, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Detergent', size: 'm', flags: ['chemical']}, {name: 'Fabric softener', size: 'm', flags: ['chemical']}, {name: 'Stain removal kit', size: 's', flags: ['chemical']}], surface: 'shelf'},
      {level: 'Middle shelf', icon: 'middle', zone: 'Towels · Washcloths · Cleaning rags',
        why: 'Textiles separated from chemicals keeps them clean and stain-free.',
        eye: false, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Towels', size: 'l', flags: []}, {name: 'Washcloths', size: 's', flags: []}, {name: 'Cleaning rags', size: 's', flags: []}], surface: 'shelf'},
      {level: 'Lower shelf / wall', icon: 'down', zone: 'Iron & steamer · Cleaning sprays · Misc supplies',
        why: 'Heavier items like the iron stay low; cleaning sprays stay separate from textiles.',
        eye: false, shelfIndex: 3,
        /* Was flagged `kid-safe` — the green badge — over a reason that says
           the opposite. A shelf holding cleaning sprays and a hot iron is
           not where a child helps themselves. */
        safety: {flag: 'lock-or-latch', why: 'Cleaning sprays and the hot iron should be out of reach for small children.'},
        items: [{name: 'Iron & steamer', size: 'm', flags: ['heavy']}, {name: 'Cleaning sprays', size: 's', flags: ['chemical']}, {name: 'Sponges & brushes', size: 's', flags: []}], surface: 'shelf'}
    ],
    geometry: {unit: 'in', width: 36, height: 48, depth: 14, shelfCount: 4, shelfYFracs: [0.08, 0.35, 0.62, 0.90], estimated: true},
    layout: {type: 'shelves'},
    safetyNotes: [
      'Cleaning chemicals are separated from towels and linens to avoid contact and spills.',
      'Bulk chemical refills stay on the top shelf, out of reach for children.'
    ],
    productNeeds: [
      {type: 'turntable', qty: 1, purpose: 'Spin detergent and softener bottles to reach the one you need', targetZone: 'Eye level', maxDims: {w_in: 12, h_in: 5, d_in: 12}, priority: 'high'},
      {type: 'basket', qty: 2, purpose: 'One for stain removal supplies, one for dryer accessories', targetZone: 'Eye level', maxDims: {w_in: 10, h_in: 8, d_in: 13}, priority: 'high'},
      {type: 'hook-rack', qty: 1, purpose: 'Wall hooks for the iron, steamer, and a small drying rack', targetZone: 'Wall beside shelves', maxDims: null, priority: 'nice'},
      {type: 'shelf-riser', qty: 1, purpose: 'Add a second tier for towels to avoid stacking too high', targetZone: 'Middle shelf', maxDims: {w_in: 14, h_in: 7, d_in: 13}, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Label shelf zones so the system stays maintained', targetZone: 'Every zone', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'The laundry basket, folding surface, and the wall space beside the shelves all have organizing potential right now.',
    existing: [
      {icon: 'bin', title: 'Existing laundry basket', detail: 'Keep it on the floor below the shelves for dirty items.'},
      {icon: 'horizontal', title: 'Dryer-top folding surface', detail: 'Keep clear for active folding. Do not let it become storage.'},
      {icon: 'vertical', title: 'Empty wall space', detail: 'Install a hook strip for the iron and a small drying bar.'},
      {icon: 'layers', title: '4 bracket shelves', detail: 'Assign each shelf a single purpose: supplies, daily products, textiles, tools.'}
    ],
    dontBuy: 'Skip over-washer cabinet systems unless you plan to stay in this home. Shelves and hooks do 90% of the job.',
    steps: [
      {task: 'Remove everything from the shelves', time: '5 min', why: 'A clean start lets you see what you have and discard empties.'},
      {task: 'Throw away empty bottles and expired products', time: '5 min', why: 'Empty containers are the most common source of laundry room clutter.'},
      {task: 'Group chemicals separately from textiles', time: '5 min', why: 'Chemicals and clean fabrics should never share a shelf.'},
      {task: 'Place daily-use detergent and softener at eye level', time: '5 min', why: 'These are grabbed every load and need instant access.'},
      {task: 'Roll towels and stack on the middle shelf', time: '10 min', why: 'Rolled towels fit narrow shelves better and are easy to grab.'},
      {task: 'Move bulk and backup supplies to the top shelf', time: '5 min', why: 'Bulk items are heavy and infrequently needed.'},
      {task: 'Install wall hooks for the iron if hardware is available', time: '10 min', why: 'Getting the iron off the shelf frees a full zone.'},
      {task: 'Take a final photo', time: '2 min', why: 'This helps track progress and compare before / after.'}
    ],
    time: '40–70 min',
    cost: '$0 / $25–60'
  };
}

function kidsScenario() {
  return {
    spaceType: 'Kids’ storage',
    summary: 'A 36-inch-wide, 48-inch-tall shelving unit in a children’s room with four shelves. Toys, books, art supplies, and games are mixed together. Building blocks spill from an overflowing bin. Small game pieces and art supplies are loose on the same shelf. Books are stacked horizontally instead of upright. Everything is technically reachable by kids, but nothing has a clear home.',
    categories: ['Toys', 'Board games & puzzles', 'Art supplies', 'Books', 'Stuffed animals', 'Building blocks', 'Dress-up & costumes', 'School supplies'],
    problems: [
      'No category separation. Toys, books, and art supplies are mixed on every shelf',
      'Small game pieces and art supplies pose a choking risk for younger children',
      'Building blocks overflow their bin and end up on the floor',
      'Books stacked horizontally make it hard to pull one out without toppling the pile',
      'The dress-up bin is stuffed so tightly that costumes get wrinkled and ignored'
    ],
    opportunities: [
      'Color-coded bins by category teach kids where things go back',
      'Books displayed spine-out or face-out on a ledge get read more often',
      'A dedicated art-supply caddy can move to the table for projects',
      'Wall hooks can hold dress-up costumes, backpacks, and frequently used items',
      'Separating small pieces into a latched container improves safety for toddlers'
    ],
    map: [
      {level: 'Top shelf', icon: 'up', zone: 'Board games · Puzzles · Small-piece items',
        why: 'Items with small pieces belong on the highest shelf, supervised by an adult.',
        eye: false, shelfIndex: 0,
        /* The third of these, and in the kids' room of all places: the badge
           said kid-safe over a reason about choking hazards, on the row whose
           own `why` says it is the highest shelf and adult-supervised. The
           items carry no hazard flag — "choking hazard" is not in the flag
           vocabulary — so enforceHazardZones cannot reach this one, which is
           why the data is where it gets fixed. `keep-high` is what the row
           was already describing. */
        safety: {flag: 'keep-high', why: 'Small game pieces and puzzle parts are choking hazards for children under 3.'},
        items: [{name: 'Board games', size: 'l', flags: []}, {name: 'Puzzles', size: 'm', flags: []}, {name: 'Small-piece kits', size: 's', flags: []}], surface: 'shelf'},
      {level: 'Eye level (kid height)', icon: 'eye', zone: 'Books · Coloring books · Favorite toys',
        why: 'Kid eye level means they will actually choose and return these items independently.',
        eye: true, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Books', size: 'm', flags: ['kid-frequent']}, {name: 'Coloring & activity books', size: 'm', flags: ['kid-frequent']}, {name: 'Favorite toys', size: 's', flags: ['kid-frequent']}], surface: 'shelf'},
      {level: 'Lower shelf', icon: 'down', zone: 'Building blocks · Large toys · Stuffed animals',
        why: 'Large, heavy bins of blocks stay low where kids can pull them out safely.',
        eye: false, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Building blocks', size: 'l', flags: ['heavy', 'kid-frequent']}, {name: 'Large toys', size: 'l', flags: ['kid-frequent']}, {name: 'Stuffed animals', size: 'l', flags: ['kid-frequent']}], surface: 'shelf'},
      {level: 'Floor / hooks', icon: 'down', zone: 'Dress-up · Art caddy · School supplies',
        why: 'Floor bins and wall hooks let kids grab costumes and supplies without climbing.',
        eye: false, shelfIndex: 3,
        safety: {flag: null, why: null},
        items: [{name: 'Dress-up & costumes', size: 'l', flags: ['kid-frequent']}, {name: 'Art supply caddy', size: 'm', flags: ['kid-frequent']}, {name: 'School supplies', size: 's', flags: ['kid-frequent']}], surface: 'floor'}
    ],
    geometry: {unit: 'in', width: 36, height: 48, depth: 12, shelfCount: 4, shelfYFracs: [0.08, 0.35, 0.62, 0.90], estimated: true},
    layout: {type: 'shelves'},
    safetyNotes: [
      'Board games and puzzles with small pieces live on the top shelf, where an adult can supervise access.',
      'All bins are open-top and lightweight so kids can pull them out without tipping heavy containers.',
      'Sharp scissors and craft knives in the art supplies are stored in a closed caddy, not loose.'
    ],
    productNeeds: [
      {type: 'basket', qty: 4, purpose: 'Color-coded bins for blocks, animals, costumes, and miscellaneous', targetZone: 'Every shelf', maxDims: {w_in: 12, h_in: 10, d_in: 11}, priority: 'high'},
      {type: 'clear-bin', qty: 1, purpose: 'Latched container for small game pieces and puzzle parts', targetZone: 'Top shelf', maxDims: {w_in: 10, h_in: 8, d_in: 11}, priority: 'high'},
      {type: 'hook-rack', qty: 1, purpose: 'Low wall hooks for dress-up costumes and backpacks', targetZone: 'Wall beside shelf', maxDims: null, priority: 'nice'},
      {type: 'shelf-riser', qty: 1, purpose: 'Create a front-facing book display ledge on the wall', targetZone: 'Wall beside shelf', maxDims: {w_in: 24, h_in: 4, d_in: 5}, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Picture labels so pre-readers know where items go back', targetZone: 'Every bin', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'Two fabric bins and three wall hooks are already installed. They just need better assignments.',
    existing: [
      {icon: 'bin', title: '2 fabric bins', detail: 'Empty, sort, and assign one to blocks and one to stuffed animals.'},
      {icon: 'horizontal', title: '3 wall hooks', detail: 'Assign to backpack, dress-up favorites, and a daily jacket.'},
      {icon: 'down', title: 'Floor play area', detail: 'Keep clear of storage. This is the play zone, not overflow.'},
      {icon: 'vertical', title: 'Wall space beside shelf', detail: 'Ideal for a picture-book ledge or more hooks.'}
    ],
    dontBuy: 'Skip tall storage towers. Kids should reach every shelf independently. A 48-inch max height is safer and more practical.',
    steps: [
      {task: 'Pull everything off the shelves and sort into categories', time: '15 min', why: 'You will likely find broken toys, missing pieces, and items to donate. Editing first is key.'},
      {task: 'Set aside small-piece games and puzzles for the top shelf', time: '5 min', why: 'Small pieces need adult supervision and should be kept separate.'},
      {task: 'Place books upright at kid eye level', time: '5 min', why: 'Spine-out books get chosen more often than horizontal stacks.'},
      {task: 'Fill bins with blocks and stuffed animals on the lower shelf', time: '10 min', why: 'Heavy bins go low so kids pull them out safely.'},
      {task: 'Assign dress-up costumes to floor bins or low hooks', time: '5 min', why: 'Costumes on hooks stay wrinkle-free and are easy for kids to grab.'},
      {task: 'Make an art supply caddy that can move to the table', time: '5 min', why: 'A portable caddy means art happens at the table, not on the floor.'},
      {task: 'Add picture labels to every bin', time: '10 min', why: 'Picture labels let pre-readers put things back in the right spot.'},
      {task: 'Take a final photo', time: '2 min', why: 'This helps track progress and compare before / after.'}
    ],
    time: '45–75 min',
    cost: '$0 / $30–65'
  };
}

function atticScenario() {
  return {
    spaceType: 'Attic / storage area',
    summary: 'A 60-inch-wide shelving unit in an attic storage area with five shelves. Seasonal decorations, camping gear, archived documents, outgrown clothes, luggage, and memorabilia share space. Most boxes are cardboard with handwritten labels that have faded. The area has limited light and some items have been untouched for years. Rafters above the shelves offer additional hanging potential.',
    categories: ['Holiday decorations', 'Camping & outdoor gear', 'Luggage', 'Archived documents', 'Outgrown kids’ clothes', 'Memorabilia & keepsakes', 'Extra bedding & linens', 'Seasonal sports equipment'],
    problems: [
      'Faded handwritten labels make it impossible to find items without opening every box',
      'Cardboard boxes are deteriorating and some have moisture damage',
      'Items untouched for 3+ years may no longer be needed',
      'Camping gear is buried behind holiday decorations and requires moving 4 boxes to reach',
      'No system for seasonal rotation. Summer gear blocks winter decorations in November'
    ],
    opportunities: [
      'Replacing cardboard with clear bins makes contents visible even in low light',
      'A seasonal rotation system places the current season’s items at the front',
      'Hanging luggage or duffle bags from rafters frees a full shelf',
      'Bold, large-print labels compensate for low light',
      'An annual review date on each box prompts re-evaluation'
    ],
    map: [
      {level: 'Top shelf', icon: 'up', zone: 'Memorabilia · Keepsakes · Archive documents',
        why: 'Rarely touched items that need preservation belong on the highest shelf, away from floor moisture.',
        eye: false, shelfIndex: 0,
        safety: {flag: 'keep-high', why: 'Archived documents and keepsakes stay dry and undisturbed on the top shelf.'},
        items: [{name: 'Memorabilia boxes', size: 'l', flags: []}, {name: 'Archived documents', size: 'm', flags: []}, {name: 'Photo albums', size: 'm', flags: ['fragile']}], surface: 'shelf'},
      {level: 'Upper shelf', icon: 'layers', zone: 'Off-season decorations · Out-of-rotation items',
        why: 'The opposite season’s decorations stay accessible but not in the front row.',
        eye: false, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Off-season holiday bins', size: 'l', flags: []}, {name: 'Outgrown clothes', size: 'l', flags: []}, {name: 'Extra bedding', size: 'l', flags: []}], surface: 'shelf'},
      {level: 'Eye level', icon: 'eye', zone: 'Current-season decorations · Frequently accessed items',
        why: 'Items you need this season should be at the front and at arm height.',
        eye: true, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Current-season decorations', size: 'l', flags: []}, {name: 'Gift wrap & bags', size: 'm', flags: []}, {name: 'Party supplies', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Lower shelf', icon: 'down', zone: 'Camping gear · Sports equipment · Heavy items',
        why: 'Heavy gear stays low for safe lifting and is easier to pull out from here.',
        eye: false, shelfIndex: 3,
        safety: {flag: null, why: null},
        items: [{name: 'Camping gear', size: 'l', flags: ['heavy']}, {name: 'Sports equipment', size: 'l', flags: []}, {name: 'Coolers & large items', size: 'l', flags: ['heavy']}], surface: 'shelf'},
      {level: 'Floor / rafters', icon: 'down', zone: 'Luggage · Large seasonal items · Overflow',
        why: 'Luggage and oversized items fit best on the floor or hung from rafters.',
        eye: false, shelfIndex: 4,
        safety: {flag: null, why: null},
        items: [{name: 'Luggage', size: 'l', flags: ['heavy']}, {name: 'Large seasonal items', size: 'l', flags: []}, {name: 'Overflow bins', size: 'l', flags: []}], surface: 'floor'}
    ],
    geometry: {unit: 'in', width: 60, height: 72, depth: 24, shelfCount: 5, shelfYFracs: [0.08, 0.28, 0.48, 0.70, 0.92], estimated: true},
    layout: {type: 'shelves'},
    safetyNotes: [
      'Heavy bins should always be on lower shelves to prevent injury when pulling them down.',
      'Check for moisture damage and mildew before reorganizing. Damaged items may need to be discarded.'
    ],
    productNeeds: [
      {type: 'clear-bin', qty: 6, purpose: 'Replace cardboard boxes so contents are visible in low light', targetZone: 'Every shelf', maxDims: {w_in: 18, h_in: 14, d_in: 22}, priority: 'high'},
      {type: 'label-set', qty: 2, purpose: 'Bold, large-print labels readable from a distance in dim lighting', targetZone: 'Every bin', maxDims: null, priority: 'high'},
      {type: 'airtight-container', qty: 2, purpose: 'Protect archived documents and photos from moisture', targetZone: 'Top shelf', maxDims: {w_in: 16, h_in: 10, d_in: 22}, priority: 'nice'},
      {type: 'hook-rack', qty: 1, purpose: 'Hang luggage or duffle bags from rafters to free shelf space', targetZone: 'Rafters above', maxDims: null, priority: 'nice'},
      {type: 'basket', qty: 2, purpose: 'Corral loose camping accessories and sports gear', targetZone: 'Lower shelf', maxDims: {w_in: 16, h_in: 12, d_in: 22}, priority: 'nice'}
    ],
    existingLede: 'The five shelves and rafter space above give you more capacity than you think. The real issue is visibility and rotation.',
    existing: [
      {icon: 'layers', title: '5 shelves', detail: 'Assign each shelf a clear season or category. No mixing.'},
      {icon: 'up', title: 'Exposed rafters', detail: 'Hang lightweight luggage or duffle bags to free a shelf.'},
      {icon: 'down', title: 'Floor space', detail: 'Reserve for oversized items like luggage, camp chairs, and coolers.'},
      {icon: 'horizontal', title: 'Deep shelf depth', detail: 'Use the 24-inch depth by placing current-season items in front.'}
    ],
    dontBuy: 'Skip vacuum-seal bags for holiday decorations. Fragile ornaments can crack under compression. Use structured bins instead.',
    steps: [
      {task: 'Pull everything out and sort into keep, donate, and trash', time: '30 min', why: 'Attics accumulate items that are no longer needed. Editing first is critical.'},
      {task: 'Check all boxes for moisture damage or mildew', time: '10 min', why: 'Damaged items can ruin neighboring boxes if not removed.'},
      {task: 'Replace deteriorating cardboard boxes with clear bins', time: '15 min', why: 'Clear bins survive attic temperature swings and let you see contents in dim light.'},
      {task: 'Label every bin with bold, large-print labels', time: '10 min', why: 'Faded handwriting was the original problem. Solve it permanently.'},
      {task: 'Place current-season items at eye level, off-season behind', time: '10 min', why: 'Seasonal rotation means you never dig through out-of-season items.'},
      {task: 'Move heavy camping and sports gear to the lower shelf', time: '10 min', why: 'Heavy items at height are unsafe in any storage area.'},
      {task: 'Hang luggage from rafters if possible', time: '10 min', why: 'Luggage is bulky but lightweight. Perfect for rafter hooks.'},
      {task: 'Write an annual review date on each bin', time: '5 min', why: 'A date prompts you to re-evaluate contents instead of storing them forever.'},
      {task: 'Take a final photo', time: '2 min', why: 'This helps track progress and compare before / after.'}
    ],
    time: '90–150 min',
    cost: '$0 / $60–120'
  };
}

function otherScenario() {
  return {
    spaceType: 'Other',
    summary: 'A general-purpose storage area with four shelves. A mix of frequently used items, backup supplies, and seasonal odds and ends share space with no clear system. Items are placed wherever they fit rather than where they belong, and a few things have been here long enough that their purpose is forgotten.',
    categories: ['Frequently used items', 'Backup supplies', 'Seasonal items', 'Miscellaneous', 'Electronics & cables', 'Office supplies', 'Craft supplies', 'Household tools'],
    problems: [
      'No category system. Items are placed wherever they fit at the moment',
      'Frequently used items are blocked by rarely used ones',
      'A bin of miscellaneous items has become a catch-all with no structure',
      'Some items have been here so long their purpose is unclear',
      'Vertical space between items and the next shelf is wasted'
    ],
    opportunities: [
      'Grouping by use frequency (daily, weekly, seasonal) creates natural zones',
      'A quick purge of forgotten items frees 20–30% of the space immediately',
      'Sorting the miscellaneous bin into categories gives everything a home',
      'Shelf risers can reclaim wasted vertical gaps',
      'Simple labels prevent the space from reverting to chaos'
    ],
    map: [
      {level: 'Top shelf', icon: 'up', zone: 'Seasonal items · Rarely needed supplies',
        why: 'Items used once or twice a year belong in the least accessible spot.',
        eye: false, shelfIndex: 0,
        safety: {flag: null, why: null},
        items: [{name: 'Seasonal items', size: 'l', flags: []}, {name: 'Rarely used supplies', size: 'm', flags: []}, {name: 'Archived items', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Eye level', icon: 'eye', zone: 'Frequently used items · Daily essentials',
        why: 'The items you reach for most often should be at the most accessible height.',
        eye: true, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Daily essentials', size: 'm', flags: []}, {name: 'Office supplies', size: 's', flags: []}, {name: 'Household tools', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Middle shelf', icon: 'middle', zone: 'Backup supplies · Craft items · Electronics',
        why: 'Secondary items that are used weekly or monthly live in the middle zone.',
        eye: false, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Backup supplies', size: 'm', flags: []}, {name: 'Craft supplies', size: 'm', flags: []}, {name: 'Cables & electronics', size: 's', flags: ['fragile']}], surface: 'shelf'},
      {level: 'Lower shelf', icon: 'down', zone: 'Heavy items · Large containers · Overflow',
        why: 'Heavy and bulky items are safest at the lowest level.',
        eye: false, shelfIndex: 3,
        safety: {flag: null, why: null},
        items: [{name: 'Heavy items', size: 'l', flags: ['heavy']}, {name: 'Large containers', size: 'l', flags: []}, {name: 'Overflow bin', size: 'l', flags: []}], surface: 'shelf'}
    ],
    geometry: {unit: 'in', width: 36, height: 60, depth: 14, shelfCount: 4, shelfYFracs: [0.08, 0.35, 0.62, 0.90], estimated: true},
    layout: {type: 'shelves'},
    safetyNotes: [
      'Heavy items always belong on lower shelves to prevent falls.',
      'If this space is accessible to children, keep sharp or small items on upper shelves.'
    ],
    productNeeds: [
      {type: 'clear-bin', qty: 3, purpose: 'Sort the miscellaneous catch-all into visible categories', targetZone: 'Every shelf', maxDims: {w_in: 12, h_in: 8, d_in: 13}, priority: 'high'},
      {type: 'shelf-riser', qty: 1, purpose: 'Reclaim vertical space between short items and the shelf above', targetZone: 'Middle shelf', maxDims: {w_in: 14, h_in: 7, d_in: 13}, priority: 'nice'},
      {type: 'drawer-organizer', qty: 1, purpose: 'Sort small items like cables, batteries, and office supplies', targetZone: 'Eye level', maxDims: {w_in: 12, h_in: 4, d_in: 13}, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Label every zone and bin so the system stays organized', targetZone: 'Every zone', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'You already have shelves and at least one bin. The first step is sorting, not shopping.',
    existing: [
      {icon: 'layers', title: '4 shelves', detail: 'Each shelf gets one purpose: daily, weekly, monthly, seasonal.'},
      {icon: 'bin', title: '1 existing bin', detail: 'Empty and re-assign to a single category instead of miscellaneous.'},
      {icon: 'vertical', title: 'Vertical gaps', detail: 'Stack or add a riser to use the space between items and the shelf above.'},
      {icon: 'keep', title: 'Keep a donation box', detail: 'Put a box by the door for items that no longer belong here.'}
    ],
    dontBuy: 'Do not buy organizers until you have purged and sorted. Most storage problems are volume problems, not container problems.',
    steps: [
      {task: 'Pull everything off the shelves', time: '10 min', why: 'You need to see every item to decide what stays and what goes.'},
      {task: 'Sort into keep, donate, and trash', time: '15 min', why: 'Reducing volume is the single most effective organizing step.'},
      {task: 'Group remaining items by how often you use them', time: '10 min', why: 'Use frequency determines which shelf each group earns.'},
      {task: 'Place daily-use items at eye level', time: '5 min', why: 'The most accessible shelf belongs to the most-used items.'},
      {task: 'Place seasonal and rarely used items on the top shelf', time: '5 min', why: 'These items do not need easy access.'},
      {task: 'Put heavy items on the bottom shelf', time: '5 min', why: 'Heavy items are safer and more stable at the lowest level.'},
      {task: 'Label each shelf zone', time: '5 min', why: 'Labels prevent the space from reverting to a catch-all.'},
      {task: 'Take a final photo', time: '2 min', why: 'This helps track progress and compare before / after.'}
    ],
    time: '40–70 min',
    cost: '$0 / $25–55'
  };
}

/* ---------- Scenario lookup ---------- */

function drawersScenario() {
  return {
    spaceType: 'Kitchen drawers',
    summary: 'A bank of four kitchen drawers doing four different jobs badly: utensils tangled in the top drawer, cooking tools jammed at angles below, towels mixed with gadgets, and a deep bottom drawer of lids without pots. Nothing has a fixed spot, so every drawer gets rummaged daily.',
    categories: ['Everyday utensils', 'Cooking tools', 'Kitchen towels', 'Food storage lids', 'Gadgets & rarely used tools', 'Foil & wraps', 'Takeout extras', 'Batteries & misc'],
    problems: [
      'Utensils, gadgets, and takeout extras share drawers with no dividers',
      'The one utensil tray slides around and is too small for the drawer',
      'Food-storage lids have no matching containers nearby',
      'Sharp tools sit loose where fingers reach in blind',
      'Duplicates hide at the back of every drawer'
    ],
    opportunities: [
      'Full-width dividers would give every tool a fixed slot',
      'The deep drawer can hold containers WITH their lids, stored upright',
      'Matching drawer jobs to kitchen zones cuts steps while cooking',
      'A five-minute purge of duplicates frees a third of the space'
    ],
    map: [
      {level: 'Top drawer', icon: 'up', zone: 'Everyday utensils · Measuring tools',
        why: 'The easiest drawer to open one-handed should hold what you touch every day.',
        eye: true, shelfIndex: 0,
        safety: {flag: null, why: null},
        items: [{name: 'Everyday utensils', size: 's', flags: []}, {name: 'Measuring tools', size: 's', flags: []}], surface: 'drawer'},
      {level: 'Second drawer', icon: 'middle', zone: 'Cooking tools · Sharp tools together',
        why: 'Grouping sharp tools in one guarded spot keeps blind reaches safe.',
        eye: false, shelfIndex: 1,
        safety: {flag: 'keep-high', why: 'Sharp tools stay in one known drawer, out of low drawers kids open.'},
        items: [{name: 'Cooking tools', size: 's', flags: []}, {name: 'Sharp tools', size: 's', flags: ['sharp']}], surface: 'drawer'},
      {level: 'Third drawer', icon: 'middle', zone: 'Kitchen towels · Foil & wraps',
        why: 'Soft, flat items stack well in a standard drawer and free space elsewhere.',
        eye: false, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Kitchen towels', size: 'm', flags: []}, {name: 'Foil & wraps', size: 's', flags: []}], surface: 'drawer'},
      {level: 'Deep bottom drawer', icon: 'down', zone: 'Food storage containers with lids · Bulky gadgets',
        why: 'Deep drawers hold containers upright with lids on, so pairs never separate.',
        eye: false, shelfIndex: 3,
        safety: {flag: 'kid-safe', why: 'The reachable bottom drawer holds only safe, unbreakable items.'},
        items: [{name: 'Containers & lids', size: 'm', flags: []}, {name: 'Bulky gadgets', size: 'm', flags: []}], surface: 'drawer'}
    ],
    geometry: {unit: 'in', width: 24, height: 30, depth: 20, shelfCount: 4, shelfYFracs: [0.14, 0.38, 0.62, 0.86], estimated: true},
    layout: {type: 'drawer-bank'},
    safetyNotes: [
      'Sharp tools live together in the second drawer. Never loose in a drawer children can open.',
      'The bottom drawer holds only unbreakable, kid-safe items.'
    ],
    productNeeds: [
      {type: 'drawer-organizer', qty: 3, purpose: 'Give every utensil and tool a fixed slot, one tray per drawer', targetZone: 'Every drawer', maxDims: {w_in: 22, h_in: 3, d_in: 19}, priority: 'high'},
      {type: 'label-set', qty: 1, purpose: 'Label each drawer front so the whole household refiles correctly', targetZone: 'Every drawer', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'Your existing utensil tray still works. It just needs to become one slot inside a full-width system.',
    existing: [
      {icon: 'bin', title: 'Reuse: utensil tray', detail: 'Slot it into the new divider layout for small items.'},
      {icon: 'down', title: 'Deep bottom drawer', detail: 'Store containers upright with lids on.'},
      {icon: 'horizontal', title: 'Full drawer widths', detail: 'Dividers turn dead front strips into usable slots.'}
    ],
    dontBuy: 'Skip single-purpose gadget organizers. Full-width adjustable dividers cover every drawer shape.',
    steps: [
      {task: 'Empty all four drawers onto the counter', time: '10 min', why: 'You cannot slot things until you see everything at once.'},
      {task: 'Pull out duplicates, broken tools, and takeout extras', time: '10 min', why: 'Most drawer clutter is things you would never choose to keep.'},
      {task: 'Match every container to its lid. Recycle strays', time: '5 min', why: 'Lids without containers are pure clutter.'},
      {task: 'Group by job: daily utensils, cooking tools, towels, storage', time: '10 min', why: 'Each drawer gets exactly one job.'},
      {task: 'Load drawers top to bottom by frequency of use', time: '10 min', why: 'The top drawer earns the everyday items.'},
      {task: 'Place sharp tools together, edges facing one way', time: '5 min', why: 'Blind reaches stay safe when blades have a known home.'},
      {task: 'Label the inside edge of each drawer', time: '5 min', why: 'Labels keep the system alive after busy weeks.'}
    ],
    time: '45–60 min',
    cost: '$0 / $25–45'
  };
}

function junkScenario() {
  return {
    spaceType: 'Junk drawer',
    summary: 'One classic junk drawer: batteries rolling loose, a tangle of charging cables, takeout menus, three kinds of tape, pens that may or may not work, and small tools buried underneath. It all fits. It just has no zones, so finding anything means digging.',
    categories: ['Batteries', 'Pens & markers', 'Tape & adhesives', 'Small tools', 'Charging cables', 'Keys & spares', 'Paper & menus', 'Odds & ends'],
    problems: [
      'No zones. Items migrate and bury each other',
      'Dead batteries mixed with fresh ones',
      'Cables tangle around everything else',
      'Paper takes a third of the drawer and is never referenced',
      'Half the pens do not work'
    ],
    opportunities: [
      'Four to six small trays create instant zones',
      'A two-minute pen test frees a surprising amount of space',
      'Cables coiled and clipped take a quarter of their loose volume',
      'Menus and paper can live in a folder elsewhere. Or your phone'
    ],
    map: [
      {level: 'The drawer', icon: 'middle', zone: 'Tools & tape · Batteries · Pens · Cables · Spares',
        why: 'One tray per category. The drawer stays useful because every zone is obvious.',
        eye: true, shelfIndex: 0,
        safety: {flag: null, why: null},
        items: [{name: 'Small tools', size: 's', flags: ['sharp']}, {name: 'Batteries', size: 's', flags: []}, {name: 'Pens & tape', size: 's', flags: []}, {name: 'Cables', size: 's', flags: []}], surface: 'drawer'}
    ],
    geometry: {unit: 'in', width: 20, height: 6, depth: 20, shelfCount: 1, shelfYFracs: [0.5], estimated: true},
    layout: {type: 'drawer-bank'},
    safetyNotes: [
      'Utility knife and scissors point the same direction in their own tray, blades closed.'
    ],
    productNeeds: [
      {type: 'drawer-organizer', qty: 1, purpose: 'A modular tray set that turns one pile into five zones', targetZone: 'The drawer', maxDims: {w_in: 19, h_in: 3, d_in: 19}, priority: 'high'},
      {type: 'label-set', qty: 1, purpose: 'Label each tray so the drawer never re-junks', targetZone: 'The drawer', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'Small boxes and jar lids you already own can zone this drawer today. Trays just look nicer.',
    existing: [
      {icon: 'bin', title: 'Reuse: small boxes', detail: 'Check-sized boxes and lids make free drawer trays.'},
      {icon: 'horizontal', title: 'Full drawer width', detail: 'Fits five zones across with room to spare.'}
    ],
    dontBuy: 'Skip the giant "junk drawer organizer" kits. A handful of small trays does the same job for less.',
    steps: [
      {task: 'Dump the entire drawer onto a towel', time: '2 min', why: 'A full reset beats sorting in place.'},
      {task: 'Test every pen; toss the dead ones', time: '3 min', why: 'Dead pens are the #1 junk-drawer squatter.'},
      {task: 'Check batteries. Separate fresh from questionable', time: '3 min', why: 'Loose mystery batteries waste space and time.'},
      {task: 'Coil each cable and clip or tie it', time: '5 min', why: 'Coiled cables take a quarter of the space.'},
      {task: 'Relocate paper and menus out of the drawer', time: '3 min', why: 'Reference paper belongs in a folder, not prime kitchen space.'},
      {task: 'Assign one tray per category and load them', time: '8 min', why: 'Obvious zones are what keep a junk drawer from re-junking.'},
      {task: 'Label the trays', time: '3 min', why: 'Labels make the household put things back.'}
    ],
    time: '25–35 min',
    cost: '$0 / $15–25'
  };
}

function bathroomScenario(setupId) {
  const cabinet = isCabinet(setupId);
  const plan = {
    spaceType: 'Bathroom vanity',
    summary: cabinet
      ? 'An under-sink vanity cabinet plus two shallow drawers. Skincare, hair tools, cleaning sprays, and backstock all share the cabinet floor around the plumbing, so everything gets knocked over reaching past it. The drawers hold a mix of daily items and expired products.'
      : 'Open wall shelves, 30 inches wide. Skincare, hair tools, cleaning sprays, and backstock all crowd the same few shelves, so everything gets knocked over reaching past it. The shelves hold a mix of daily items and expired products.',
    categories: ['Daily skincare', 'Hair tools & products', 'Cleaning supplies', 'Backstock (soap, paper)', 'First aid', 'Travel & samples', 'Makeup', 'Expired products'],
    problems: [
      'Cleaning chemicals sit within easy reach next to skincare',
      cabinet ? 'Everything stacks on the cabinet floor, so back items are invisible' : 'Everything stacks two deep, so back items are invisible',
      'Expired products crowd out the ones in daily rotation',
      'Hair tools tangle with their own cords',
      'Backstock is scattered, so duplicates keep getting bought'
    ],
    opportunities: [
      cabinet ? 'Stacking bins around the plumbing double the cabinet capacity' : 'Stacking bins double what each shelf holds',
      cabinet ? 'A turntable makes corner skincare visible in one spin' : 'A turntable brings skincare at the back into view in one spin',
      'The drawers can hold complete morning and evening routines',
      'A five-minute expiry purge frees a third of the space'
    ],
    map: [
      {level: 'Top drawer', icon: 'up', zone: 'Morning routine · Daily skincare',
        why: cabinet ? 'The first drawer you open should run your whole morning.' : 'The shelf you reach first should run your whole morning.',
        eye: true, shelfIndex: 0,
        safety: {flag: null, why: null},
        items: [{name: 'Daily skincare', size: 's', flags: []}, {name: 'Makeup', size: 's', flags: []}], surface: 'drawer'},
      {level: 'Second drawer', icon: 'middle', zone: 'Hair accessories · First aid basics',
        why: 'Small, frequently grabbed items stay findable in shallow drawers.',
        eye: false, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Hair accessories', size: 's', flags: []}, {name: 'First aid', size: 's', flags: []}], surface: 'drawer'},
      {level: 'Cabinet: upper zone', icon: 'vertical', zone: cabinet ? 'Cleaning supplies, together in a caddy' : 'Cleaning supplies, up high in a caddy',
        why: cabinet ? 'Chemicals go in one liftable caddy, behind a door that latches.' : 'Chemicals go in one liftable caddy on the highest usable level.',
        eye: false, shelfIndex: 2,
        safety: {flag: 'lock-or-latch', why: 'Sprays and chemicals stay latched away from kids and pets.'},
        items: [{name: 'Cleaning sprays', size: 'm', flags: ['chemical']}, {name: 'Chemical refills', size: 'm', flags: ['chemical']}], surface: 'shelf'},
      {level: 'Cabinet: floor', icon: 'down', zone: 'Backstock · Hair tools in a bin · Bulk paper',
        why: 'Heavy and bulky items sit stable on the cabinet floor in labeled bins.',
        eye: false, shelfIndex: 3,
        safety: {flag: null, why: null},
        items: [{name: 'Backstock', size: 'm', flags: []}, {name: 'Hair tools', size: 'm', flags: []}, {name: 'Bulk paper', size: 'l', flags: []}], surface: 'floor'}
    ],
    geometry: {unit: 'in', width: 30, height: 32, depth: 19, shelfCount: 4, shelfYFracs: [0.20, 0.42, 0.64, 0.88], estimated: true},
    layout: {type: 'under-sink', sections: [{id: 'drawers', label: 'Drawers', place: 'upper', rows: [0, 1]}, {id: 'cabinet', label: 'Cabinet', place: 'lower', rows: [2, 3]}]},
    safetyNotes: [
      cabinet ? 'Cleaning chemicals live in one caddy, behind a latch if small kids are in the house.'
        : 'Cleaning chemicals live in one caddy on the highest level, behind a latch if small kids are in the house.',
      'Nothing breakable sits above the toilet-paper reach zone.'
    ],
    productNeeds: [
      {type: 'clear-bin', qty: 2, purpose: cabinet ? 'Stackable bins that work around the plumbing' : 'Stackable bins that double what a shelf holds', targetZone: 'Cabinet: floor', maxDims: {w_in: 12, h_in: 8, d_in: 18}, priority: 'high'},
      {type: 'turntable', qty: 1, purpose: cabinet ? 'Spin skincare into view in the deep corner' : 'Spin skincare into view from the back of the shelf', targetZone: 'Cabinet: floor', maxDims: {w_in: 10, h_in: 5, d_in: 10}, priority: 'nice'},
      {type: 'drawer-organizer', qty: 2, purpose: 'Slot the routines so they stay separated', targetZone: 'Top drawer', maxDims: {w_in: 18, h_in: 2.5, d_in: 17}, priority: 'nice'},
      {type: 'safety-latch', qty: 1, purpose: 'Latch the chemical zone away from small children', targetZone: 'Cabinet: upper zone', maxDims: null, priority: 'high'}
    ],
    existingLede: 'The cabinet has more height than floor. Use what you own to build up, not out.',
    existing: [
      {icon: 'bin', title: 'Reuse: shoe-box bins', detail: 'Sturdy boxes become free backstock bins.'},
      cabinet ? {icon: 'vertical', title: 'Cabinet height', detail: 'Stack bins two-high beside the plumbing.'}
        : {icon: 'vertical', title: 'Shelf height', detail: 'Stack bins two-high where the gap between shelves allows.'},
      {icon: 'drawer', title: 'Two shallow drawers', detail: 'Dedicate one per routine. Morning and evening.'}
    ],
    dontBuy: cabinet
      ? 'Skip vanity-specific organizers sized for magazine bathrooms. Standard stacking bins fit better around real plumbing.'
      : 'Skip decorative organizers sized for magazine bathrooms. Standard stacking bins fit real shelves better.',
    steps: [
      {task: cabinet ? 'Empty the vanity and drawers completely' : 'Empty the shelves completely', time: '10 min', why: 'Bathroom clutter hides expired products at every layer.'},
      {task: 'Toss expired and empty products', time: '10 min', why: 'Usually a third of the volume goes straight to the bin.'},
      {task: 'Group: daily, weekly, backstock, cleaning', time: '10 min', why: 'Frequency decides who gets the drawers.'},
      {task: cabinet ? 'Load the drawers with daily routines only' : 'Place daily skincare and hair accessories at eye level', time: '5 min', why: 'Prime spots are for everyday items, not someday items.'},
      {task: cabinet ? 'Put all chemicals in one caddy' : 'Put all chemicals in one caddy, up high', time: '5 min', why: 'One liftable caddy is safer and easier to clean with.'},
      {task: 'Bin the backstock and label the bins', time: '10 min', why: 'Visible backstock stops duplicate buying.'},
      {task: 'Coil hair-tool cords and stand tools in a bin', time: '5 min', why: 'Tangled cords are why tools get dumped on the counter.'}
    ],
    time: '45–60 min',
    cost: '$0 / $35–60'
  };
  // Three open shelves share the vanity's two drawers and two cabinet levels.
  // Keep hair accessories with the daily routine so the bottom shelf has
  // room for backstock. The chemical caddy still gets a shelf of its own.
  if (setupId === 'wallshelf') {
    const [daily, supplies] = plan.map;
    daily.items.push(supplies.items.shift());
    daily.zone += ' · Hair accessories';
    supplies.zone = 'First aid basics';
  }
  return plan;
}

function linenScenario(setupId) {
  const plan = {
    spaceType: 'Linen closet',
    summary: 'A five-shelf linen closet where sheet sets have separated from their pillowcases, towels lean in unstable stacks, and spare blankets compress everything below them.',
    categories: ['Bath towels', 'Hand towels & washcloths', 'Sheet sets', 'Blankets & duvets', 'Guest bedding', 'Toiletry backstock', 'Beach towels', 'Heating pads & extras'],
    problems: [
      'Sheet sets split apart. Matching a set means unfolding stacks',
      'Towel stacks are too tall and topple when one is pulled',
      'Bulky blankets crush the shelves below them',
      'No zones by room or by person, so everyone digs',
      'Backstock toiletries hide behind linens and expire'
    ],
    opportunities: [
      'Folding sheet sets INTO one pillowcase keeps sets together forever',
      'Two shorter towel stacks beat one tall one',
      'Blankets belong up top in breathable bins',
      'Labeled shelf zones let guests and kids self-serve'
    ],
    map: [
      {level: 'Top shelf', icon: 'up', zone: 'Blankets · Duvets · Seasonal bedding',
        why: 'Light but bulky items store safely overhead in breathable bins.',
        eye: false, shelfIndex: 0,
        safety: {flag: 'keep-high', why: 'Bulk stays overhead; nothing heavy or breakable up top.'},
        items: [{name: 'Blankets', size: 'l', flags: []}, {name: 'Seasonal bedding', size: 'l', flags: []}], surface: 'shelf'},
      {level: 'Eye level', icon: 'eye', zone: 'Bath towels · Hand towels, in two short stacks',
        why: 'The most-grabbed linens belong exactly at eye level.',
        eye: true, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Bath towels', size: 'm', flags: []}, {name: 'Hand towels', size: 's', flags: []}], surface: 'shelf'},
      {level: 'Middle shelf', icon: 'middle', zone: 'Sheet sets, folded into their pillowcases, by bed size',
        why: 'One package per set means no more matching hunt.',
        eye: false, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Queen sets', size: 'm', flags: []}, {name: 'Twin sets', size: 'm', flags: []}, {name: 'Guest sets', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Lower shelf', icon: 'down', zone: 'Toiletry backstock · First-aid overflow, in labeled bins',
        why: 'Backstock stays visible in bins so duplicates stop happening.',
        eye: false, shelfIndex: 3,
        safety: {flag: null, why: null},
        items: [{name: 'Toiletry backstock', size: 'm', flags: []}, {name: 'First-aid overflow', size: 's', flags: []}], surface: 'shelf'},
      {level: 'Floor', icon: 'down', zone: 'Beach towels bin · Heating pads · Bulky extras',
        why: 'Sturdy floor bins swallow the awkward, occasional items.',
        eye: false, shelfIndex: 4,
        safety: {flag: 'kid-safe', why: 'Floor level holds only soft, safe items kids can grab.'},
        items: [{name: 'Beach towels', size: 'l', flags: []}, {name: 'Heating pads', size: 's', flags: []}], surface: 'floor'}
    ],
    geometry: {unit: 'in', width: 36, height: 78, depth: 16, shelfCount: 5, shelfYFracs: [0.10, 0.30, 0.50, 0.70, 0.92], estimated: true},
    layout: {type: 'shelves'},
    safetyNotes: [
      'Only light, soft items overhead. Pulling a blanket down should never bring anything hard with it.'
    ],
    productNeeds: [
      {type: 'basket', qty: 2, purpose: 'Breathable baskets for blankets up top', targetZone: 'Top shelf', maxDims: {w_in: 16, h_in: 12, d_in: 15}, priority: 'nice'},
      {type: 'clear-bin', qty: 2, purpose: 'Keep toiletry backstock visible and contained', targetZone: 'Lower shelf', maxDims: {w_in: 12, h_in: 8, d_in: 15}, priority: 'high'},
      {type: 'label-set', qty: 1, purpose: 'Label shelf edges by zone so linens return home', targetZone: 'Every shelf', maxDims: null, priority: 'high'}
    ],
    existingLede: 'Pillowcases are the free organizing product here. Every sheet set can be bundled inside one of its own.',
    existing: [
      {icon: 'basket', title: 'Reuse: laundry basket', detail: setupId === 'cabinetL' ? 'A small basket keeps beach towels together on the lower shelf.' : 'Becomes the beach-towel bin on the floor.'},
      {icon: 'up', title: 'Top shelf', detail: 'A good home for every blanket in the house.'},
      {icon: 'shelf', title: 'Deep shelves', detail: 'Two short stacks front-to-back beat one tall stack.'}
    ],
    dontBuy: 'Skip matching wicker sets until the zones have survived a month. Pillowcase bundling is free and does most of the work.',
    steps: [
      {task: 'Empty the closet one shelf at a time', time: '10 min', why: 'Linens hide worn-out strays in every stack.'},
      {task: 'Retire thin towels and orphaned sheets to a rag bag', time: '10 min', why: 'Rag-bag candidates are taking up prime shelf space.'},
      {task: 'Fold each sheet set into one of its pillowcases', time: '15 min', why: 'One bundle per set ends the matching hunt forever.'},
      {task: 'Rebuild towels in two short stacks at eye level', time: '5 min', why: 'Short stacks stay standing when one towel is pulled.'},
      {task: 'Move all blankets to bins on the top shelf', time: '10 min', why: 'Bulk overhead frees two whole shelves below.'},
      {task: 'Bin the backstock on the lower shelf', time: '5 min', why: 'Visible backstock stops duplicate buying.'},
      {task: 'Label every shelf edge', time: '5 min', why: 'Labels let the whole household refile correctly.'}
    ],
    time: '50–75 min',
    cost: '$0 / $30–55'
  };
  // Give guest bedding the extra wall. The walk-in's back shelf is short
  // because the side shelves occupy both corners.
  if (setupId === 'walkinL') {
    const sheets = plan.map[2];
    plan.map.push({ ...sheets, level: 'Guest bedding', zone: 'Guest sets',
      why: 'Keep guest bedding separate so you can grab a complete set when visitors arrive.',
      items: sheets.items.splice(2, 1), shelfIndex: plan.map.length });
  }
  // A tall cabinet has a shallow door rack where the closet has a floor.
  // Use that rack for small supplies and keep the bulky things on a board.
  if (setupId === 'cabinetL') {
    const [, , , lower, door] = plan.map;
    const [firstAid] = lower.items.splice(1, 1);
    lower.items.push(...door.items);
    lower.zone = 'Toiletry backstock · ' + door.zone;
    lower.why = 'Keep spare toiletries visible in a bin beside the bulky towels and extras.';
    Object.assign(door, { level: 'Door rack', surface: 'door', icon: 'door',
      zone: 'First-aid overflow', items: [firstAid], safety: { flag: null, why: null },
      why: 'Keep spare bandages and gauze together in a shallow pocket.' });
  }
  return plan;
}

function fridgeScenario() {
  return {
    spaceType: 'Fridge & freezer',
    summary: 'A standard fridge where leftovers get lost behind condiments, produce wilts unseen in overstuffed drawers, and the door shelves carry heavy bottles they were not built for. The freezer is a single avalanche of unlabeled bags.',
    categories: ['Leftovers', 'Fresh produce', 'Dairy & eggs', 'Condiments & sauces', 'Drinks', 'Raw meat & fish', 'Frozen meals', 'Frozen vegetables & fruit'],
    problems: [
      'Leftovers disappear behind taller items and expire',
      'Raw meat sits above ready-to-eat food. A food-safety risk',
      'Produce is double-bagged and invisible, so it wilts unused',
      'Condiments occupy prime shelf space instead of the door',
      'Frozen bags are unlabeled and undated'
    ],
    opportunities: [
      'An "eat me first" bin at eye level rescues leftovers',
      'Moving raw meat to the lowest shelf fixes the safety risk in one move',
      'The crispers can actually work: one high humidity, one low',
      'Upright frozen bags act like a file drawer. Everything visible'
    ],
    map: [
      {level: 'Top shelf', icon: 'up', zone: 'Drinks · Ready-to-eat items',
        why: 'Tall bottles fit the tallest shelf, and grab-and-go stays in sight.',
        eye: false, shelfIndex: 0,
        safety: {flag: null, why: null},
        items: [{name: 'Drinks', size: 'l', flags: []}, {name: 'Ready to eat', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Eye level', icon: 'eye', zone: '“Eat me first” leftovers bin · Dairy & eggs',
        why: 'Leftovers only get eaten when they are the first thing you see.',
        eye: true, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Leftovers bin', size: 'm', flags: []}, {name: 'Dairy & eggs', size: 'm', flags: ['fragile']}], surface: 'shelf'},
      {level: 'Lowest shelf', icon: 'down', zone: 'Raw meat & fish, on a tray',
        why: 'Raw proteins belong at the bottom so nothing can drip onto ready food.',
        eye: false, shelfIndex: 2,
        /* Not a safety flag. The flags are about who lives here (kids, pets),
           and 'keep-high' on the lowest shelf said the opposite of the row;
           the food-safety reason is the row's own why. */
        safety: {flag: null, why: null},
        items: [{name: 'Raw meat & fish', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Door shelves', icon: 'door', zone: 'Condiments & sauces',
        why: 'The door is the warmest spot, and bottled sauces are the food that minds it least.',
        eye: false, shelfIndex: 3,
        safety: {flag: null, why: null},
        items: [{name: 'Condiments & sauces', size: 'm', flags: []}], surface: 'door'},
      {level: 'Crisper drawers', icon: 'drawer', zone: 'Leafy greens (high humidity) · Fruit (low humidity)',
        why: 'Set correctly, the two drawers roughly double produce life.',
        eye: false, shelfIndex: 4,
        safety: {flag: null, why: null},
        items: [{name: 'Leafy greens', size: 'm', flags: []}, {name: 'Fruit', size: 'm', flags: []}], surface: 'drawer'},
      /* 'Freezer', not 'Freezer drawer': the same plan serves a top-freezer
         fridge, whose freezer is a compartment above, not a drawer below. */
      {level: 'Freezer', icon: 'down', zone: 'Frozen vegetables · Frozen meals',
        why: 'File the bags upright and put dated meals on top. Upright bags read like files, so there is no more archaeology.',
        eye: false, shelfIndex: 5,
        safety: {flag: null, why: null},
        items: [{name: 'Frozen vegetables', size: 'm', flags: []}, {name: 'Frozen meals', size: 'm', flags: []}], surface: 'drawer'}
    ],
    geometry: {unit: 'in', width: 33, height: 66, depth: 24, shelfCount: 6, shelfYFracs: [0.10, 0.28, 0.46, 0.54, 0.62, 0.85], estimated: true},
    layout: {type: 'fridge'},
    safetyNotes: [
      'Raw meat always below ready-to-eat food. The one fridge rule that is about health, not tidiness.',
      'Kid snacks and drinks sit on the lowest door shelf where small hands reach safely.'
    ],
    productNeeds: [
      /* 16 inches deep: fridge bins run 14.5 front to back, and a 14-inch cap
         turned every one of them away on a shelf that holds them. A shallower
         measured fridge still caps this (fitNeedsToSpace). */
      {type: 'clear-bin', qty: 3, purpose: 'Leftovers “eat me first” bin plus two zone bins', targetZone: 'Eye level', maxDims: {w_in: 10, h_in: 6, d_in: 16}, priority: 'high'},
      {type: 'turntable', qty: 1, purpose: 'Spin sauces into view instead of digging', targetZone: 'Top shelf', maxDims: {w_in: 10, h_in: 5, d_in: 10}, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Date labels for leftovers and freezer bags', targetZone: 'Freezer', maxDims: null, priority: 'high'}
    ],
    existingLede: 'The fridge already has the hardware. Adjustable shelves, humidity controls, door racks. The plan mostly turns on features you own.',
    existing: [
      {icon: 'drawer', title: 'Crisper humidity controls', detail: 'High for leafy greens, low for fruit.'},
      {icon: 'shelf', title: 'Adjustable shelf', detail: 'Drop it one notch to fit bottles upright.'},
      {icon: 'door', title: 'Door shelves', detail: 'Perfect for condiments. The warmest zone is fine for them.'}
    ],
    dontBuy: 'Skip fridge-organizing hauls. Three bins and a marker cover 90% of the payoff.',
    steps: [
      {task: 'Empty one zone at a time, tossing expired items', time: '15 min', why: 'A full fridge purge stalls; zone-by-zone finishes.'},
      {task: 'Wipe shelves while they are clear', time: '5 min', why: 'A ten-second wipe now beats a deep clean later.'},
      {task: 'Move raw meat to the lowest shelf on a tray', time: '2 min', why: 'This is the single most important food-safety fix.'},
      {task: 'Set up the “eat me first” bin at eye level', time: '5 min', why: 'Leftovers only get eaten when they are seen.'},
      {task: 'Set crispers: greens high humidity, fruit low', time: '2 min', why: 'Correct settings roughly double produce life.'},
      {task: 'Move condiments to the door shelves', time: '5 min', why: 'Frees prime shelf space for food that spoils.'},
      {task: 'File freezer bags upright and date everything', time: '10 min', why: 'Upright bags end the freezer avalanche.'}
    ],
    time: '40–60 min',
    cost: '$0 / $25–45'
  };
}

function walkinScenario() {
  return {
    spaceType: 'Walk-in closet',
    summary: 'A U-shaped walk-in closet mapped wall by wall: left wall, back wall, then right wall. Long clothes crowd a single rod, folded piles slump on the back shelves, shoes pile on the floor, and the high shelves hold an unplanned mix of bags and bedding. Every wall works harder once it has one clear job.',
    categories: ['Hanging clothes', 'Folded knits & tees', 'Shoes', 'Bags & purses', 'Seasonal clothing', 'Accessories & belts', 'Spare bedding', 'Laundry overflow'],
    problems: [
      'One rod carries long and short items, so nothing hangs freely',
      'Folded piles topple because shelves have no dividers or bins',
      'Shoes have no assigned spots and migrate across the floor',
      'Seasonal items mix with daily wear on every wall',
      'High shelves hold heavy bags over head height'
    ],
    opportunities: [
      'Splitting the rods by length doubles usable hanging space',
      'The empty back-wall shelf is prime real estate for daily folded items',
      'A floor shoe rack turns the pile into a two-row grid',
      'Seasonal items can retire to the high shelves in labeled bins'
    ],
    map: [
      {level: 'Left wall: high shelf', icon: 'up', zone: 'Seasonal clothing · Spare bedding, in labeled bins',
        why: 'Out-of-season items earn the hardest-to-reach spots.',
        eye: false, shelfIndex: 0,
        safety: {flag: 'keep-high', why: 'Only light, soft bins overhead. Nothing heavy above head height.'},
        items: [{name: 'Seasonal bins', size: 'l', flags: []}, {name: 'Spare bedding', size: 'l', flags: []}], surface: 'shelf'},
      {level: 'Left wall: hanging rod', icon: 'hook', zone: 'Long items: dresses · Coats · Jumpsuits',
        why: 'Long items need the full-height drop only this rod provides.',
        eye: false, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Dresses', size: 'l', flags: []}, {name: 'Coats', size: 'l', flags: []}], surface: 'rod'},
      {level: 'Back wall: eye level', icon: 'eye', zone: 'Daily folded: knits · Tees · Jeans, in two short stacks per cubby',
        why: 'The shelf you face when you walk in should hold what you wear most.',
        eye: true, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Knits & tees', size: 'm', flags: []}, {name: 'Jeans', size: 'm', flags: []}], surface: 'shelf'},
      {level: 'Back wall: lower shelves', icon: 'down', zone: 'Bags & purses · Accessories in small bins',
        why: 'Mid-low shelves keep accessories visible without crushing them.',
        eye: false, shelfIndex: 3,
        safety: {flag: null, why: null},
        items: [{name: 'Bags & purses', size: 'm', flags: []}, {name: 'Accessories', size: 's', flags: []}], surface: 'shelf'},
      {level: 'Right wall: double rods', icon: 'hook', zone: 'Short items doubled up: shirts · Skirts · Folded-bar pants',
        why: 'Two stacked rods fit twice the short items in the same wall space.',
        eye: false, shelfIndex: 4,
        safety: {flag: null, why: null},
        items: [{name: 'Shirts', size: 'm', flags: []}, {name: 'Skirts', size: 'm', flags: []}], surface: 'rod'},
      {level: 'Floor: full run', icon: 'down', zone: 'Shoe rack rows · Laundry basket · Step stool',
        why: 'A low rack turns the shoe pile into a grid you can actually scan.',
        eye: false, shelfIndex: 5,
        safety: {flag: 'kid-safe', why: 'Floor level stays free of anything breakable or heavy.'},
        items: [{name: 'Everyday shoes', size: 'm', flags: []}, {name: 'Laundry basket', size: 'l', flags: []}], surface: 'floor'}
    ],
    geometry: {unit: 'in', width: 96, height: 84, depth: 24, shelfCount: 6, shelfYFracs: [0.08, 0.24, 0.42, 0.58, 0.74, 0.92], estimated: true},
    layout: {type: 'walkin-u', sections: [{id: 'left-wall', label: 'Left wall', place: 'left', rows: [0, 1]}, {id: 'back-wall', label: 'Back wall', place: 'back', rows: [2, 3]}, {id: 'right-wall', label: 'Right wall', place: 'right', rows: [4]}, {id: 'floor', label: 'Floor', place: 'floor', rows: [5]}]},
    safetyNotes: [
      'Heavy bags come down from overhead. High shelves hold only light, soft bins.',
      'The step stool lives on the floor run so no one climbs shelves to reach the top.'
    ],
    productNeeds: [
      {type: 'basket', qty: 3, purpose: 'Soft bins for seasonal clothing on the high shelves', targetZone: 'Left wall: high shelf', maxDims: {w_in: 16, h_in: 12, d_in: 22}, priority: 'high'},
      {type: 'clear-bin', qty: 2, purpose: 'Keep accessories visible on the lower back shelves', targetZone: 'Back wall: lower shelves', maxDims: {w_in: 12, h_in: 6, d_in: 14}, priority: 'nice'},
      {type: 'hook-rack', qty: 1, purpose: 'Belts and bags on the dead wall strip by the door', targetZone: 'Right wall: double rods', maxDims: {w_in: 18, h_in: 4, d_in: 4}, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Label bins and shelf edges so every wall keeps its job', targetZone: 'Every wall', maxDims: null, priority: 'high'}
    ],
    existingLede: 'Three walls, two rods, and a floor run. The hardware is already here. The plan just gives each wall one job.',
    existing: [
      {icon: 'hook', title: 'Two hanging rods', detail: 'Split by garment length: long on the left, doubled shorts on the right.'},
      {icon: 'shelf', title: 'Back-wall shelf gap', detail: 'Becomes the daily folded zone you face walking in.'},
      {icon: 'down', title: 'Full floor run', detail: 'Fits a two-row shoe rack plus the laundry basket.'}
    ],
    dontBuy: 'Skip closet-system overhauls. Rod discipline, a shoe rack, and labeled bins deliver most of the result.',
    steps: [
      {task: 'Empty one wall at a time. Left, back, then right', time: '20 min', why: 'Walk-ins overwhelm; wall-by-wall keeps it finishable.'},
      {task: 'Pull a donate pile as you go', time: '10 min', why: 'Every hanger you free is hanging space you get back.'},
      {task: 'Split hanging by length: long left, short right', time: '10 min', why: 'Length-sorted rods stop the crush and double capacity.'},
      {task: 'Rebuild the back wall with daily folded items', time: '10 min', why: 'Your most-worn items belong where you look first.'},
      {task: 'Bin seasonal items and lift them to the high shelves', time: '10 min', why: 'Out-of-season clothes should not occupy prime space.'},
      {task: 'Set the shoe rack on the floor run and fill it', time: '10 min', why: 'Assigned shoe spots end the pile for good.'},
      {task: 'Label bins and shelf edges by wall', time: '5 min', why: 'Labels keep three walls doing three different jobs.'}
    ],
    time: '60–90 min',
    cost: '$0 / $40–70'
  };
}

function dresserScenario() {
  return {
    spaceType: 'Dresser',
    summary: 'A four-drawer dresser where folding never survives the week. Everyday tops share a drawer with workout clothes, jeans are stacked so high the drawer jams, and the sock drawer is a single jumble. The top surface collects whatever was in someone’s hands at bedtime. Off-season overflow is wedged into every gap.',
    categories: ['Everyday tops', 'Pants & jeans', 'Underwear & socks', 'Pajamas', 'Workout clothes', 'Sweaters', 'Accessories', 'Off-season overflow'],
    problems: [
      'Stacked folding hides every shirt below the top one',
      'Jeans pile so high the second drawer jams on opening',
      'Socks and underwear share one undivided jumble',
      'Off-season clothes crowd the clothes worn every day',
      'The top surface buries accessories under daily clutter'
    ],
    opportunities: [
      'File-folding stands clothes upright so every item is visible at a glance',
      'Simple dividers keep folded stacks standing all week',
      'Moving off-season overflow out frees a full drawer',
      'A small tray on top gives pocket-contents one landing spot'
    ],
    map: [
      {level: 'Top surface', icon: 'up', zone: 'Accessories · Daily landing tray',
        why: 'A single tray catches watches, jewelry, and pocket contents so the surface stays clear.',
        eye: true, shelfIndex: 0,
        safety: {flag: null, why: null},
        items: [{name: 'Accessories', size: 's', flags: []}, {name: 'Daily tray', size: 's', flags: []}], surface: 'worktop'},
      {level: 'Top drawer', icon: 'drawer', zone: 'Underwear & socks · Pajamas',
        why: 'Small everyday items belong in the shallow drawer where nothing can bury them.',
        eye: false, shelfIndex: 1,
        safety: {flag: null, why: null},
        items: [{name: 'Underwear & socks', size: 's', flags: []}, {name: 'Pajamas', size: 's', flags: []}], surface: 'drawer'},
      {level: 'Middle drawer', icon: 'drawer', zone: 'Everyday tops · Workout clothes',
        why: 'The clothes you reach for daily get the easiest drawer, file-folded so every shirt shows.',
        eye: false, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Everyday tops', size: 'm', flags: []}, {name: 'Workout clothes', size: 'm', flags: []}], surface: 'drawer'},
      {level: 'Bottom drawer', icon: 'down', zone: 'Pants & jeans · Sweaters',
        why: 'Heavy denim and bulky knits sit low, where weight is stable and the deep drawer fits them.',
        eye: false, shelfIndex: 3,
        safety: {flag: null, why: null},
        items: [{name: 'Pants & jeans', size: 'l', flags: ['heavy']}, {name: 'Sweaters', size: 'l', flags: []}], surface: 'drawer'}
    ],
    geometry: {unit: 'in', width: 48, height: 36, depth: 18, shelfCount: 4, shelfYFracs: [0.08, 0.35, 0.62, 0.88], estimated: true},
    layout: {type: 'drawer-bank'},
    safetyNotes: [],
    productNeeds: [
      {type: 'drawer-organizer', qty: 2, purpose: 'Divide socks and underwear into sections that stay sorted', targetZone: 'Top drawer', maxDims: {w_in: 14, h_in: 4, d_in: 16}, priority: 'high'},
      {type: 'clear-bin', qty: 2, purpose: 'Box off-season overflow so it stops crowding daily drawers', targetZone: 'Bottom drawer', maxDims: {w_in: 16, h_in: 8, d_in: 16}, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Label each drawer so clothes go back to the right one', targetZone: 'Every drawer', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'The dresser already has the right drawer sizes for this system. The change is how clothes stand inside them.',
    existing: [
      {icon: 'drawer', title: 'Deep lower drawers', detail: 'Perfect height for file-folded jeans and sweaters.'},
      {icon: 'horizontal', title: 'Top surface', detail: 'Becomes a single-tray landing zone.'},
      {icon: 'vertical', title: 'Drawer depth', detail: 'Enough for upright folding, no product required.'}
    ],
    dontBuy: 'Skip drawer perfume sachets and specialty folding boards. A basic fold and a divider do the work.',
    steps: [
      {task: 'Empty one drawer at a time onto the bed', time: '10 min', why: 'Working drawer by drawer keeps the job finishable in one sitting.'},
      {task: 'Pull a donate pile as you fold', time: '10 min', why: 'Every shirt you release is drawer space you get back.'},
      {task: 'File-fold tops so they stand upright', time: '15 min', why: 'Upright folding shows every item and survives daily grabs.'},
      {task: 'Give socks and underwear divided sections', time: '10 min', why: 'Small items stay sorted only when a divider holds the line.'},
      {task: 'Move jeans and sweaters to the bottom drawer', time: '5 min', why: 'Heavy and bulky items belong low, where the deep drawer fits them.'},
      {task: 'Box off-season overflow at the back of the bottom drawer', time: '10 min', why: 'The front of every drawer should hold only the current season.'},
      {task: 'Set one tray on top for pocket contents', time: '2 min', why: 'A defined landing spot keeps the surface from becoming a pile.'},
      {task: 'Label each drawer by category', time: '5 min', why: 'Labels keep the whole household refilling drawers the same way.'},
      {task: 'Take a final photo', time: '2 min', why: 'This helps track progress and compare before / after.'}
    ],
    time: '45–70 min',
    cost: '$0 / $25–50'
  };
}

function workbenchScenario() {
  return {
    spaceType: 'Workbench',
    summary: 'A garage workbench with a pegboard wall, one upper shelf, two drawers, and open space below. The bench surface is buried under half-finished projects, hand tools, and loose hardware. Power tools sit wherever they last landed, paint and adhesives mix with safety gear, and small fasteners live in unlabeled jars and pockets.',
    categories: ['Hand tools', 'Power tools', 'Screws & fasteners', 'Paint & supplies', 'Tape & adhesives', 'Safety gear', 'Batteries & cords'],
    problems: [
      'The bench surface is storage, so there is nowhere to actually work',
      'Small fasteners are scattered across jars, pockets, and the bench top',
      'Paint and chemicals share space with safety gear',
      'Power-tool cords tangle into one knot',
      'Finding the right screwdriver means digging, not reaching'
    ],
    opportunities: [
      'The empty pegboard can give every hand tool a visible outlined home',
      'Sorting fasteners by size into labeled compartments ends the digging',
      'The upper shelf keeps chemicals up and away in one latched zone',
      'Clearing the surface returns the bench to an actual work area'
    ],
    map: [
      {level: 'Pegboard wall', icon: 'hook', zone: 'Hand tools · Most-used power tools',
        why: 'Tools you reach for constantly hang in sight at arm’s reach, one outlined spot each.',
        eye: true, shelfIndex: 0,
        safety: {flag: null, why: null},
        items: [{name: 'Hand tools', size: 'm', flags: ['sharp']}, {name: 'Go-to power tools', size: 'm', flags: []}], surface: 'pegboard'},
      {level: 'Upper shelf', icon: 'up', zone: 'Paint & supplies · Tape & adhesives',
        why: 'Chemicals and adhesives stay high, together, and off the work surface.',
        eye: false, shelfIndex: 1,
        safety: {flag: 'keep-high', why: 'Paint and chemicals stay up and contained, away from the work zone.'},
        items: [{name: 'Paint & supplies', size: 'm', flags: ['chemical']}, {name: 'Tape & adhesives', size: 's', flags: []}], surface: 'shelf'},
      {level: 'Bench surface', icon: 'horizontal', zone: 'Active project only',
        why: 'The bench is a work area, not storage. Only the current project lives here.',
        eye: false, shelfIndex: 2,
        safety: {flag: null, why: null},
        items: [{name: 'Active project', size: 'l', flags: []}], surface: 'worktop'},
      {level: 'Bench drawers', icon: 'drawer', zone: 'Screws & fasteners · Batteries & cords',
        why: 'Small parts sort into labeled compartments; cords coil one-per-slot so they never tangle.',
        eye: false, shelfIndex: 3,
        safety: {flag: null, why: null},
        items: [{name: 'Screws & fasteners', size: 's', flags: ['sharp']}, {name: 'Batteries & cords', size: 's', flags: []}], surface: 'drawer'},
      {level: 'Below the bench', icon: 'down', zone: 'Heavy power tools · Safety gear',
        why: 'Heavy tools store low where lifting is safe; safety gear stays visible at the point of use.',
        eye: false, shelfIndex: 4,
        safety: {flag: 'kid-safe', why: 'Nothing sharp or chemical lives in the low zone kids can reach.'},
        items: [{name: 'Heavy power tools', size: 'l', flags: ['heavy']}, {name: 'Safety gear', size: 'm', flags: []}], surface: 'shelf'}
    ],
    geometry: {unit: 'in', width: 72, height: 72, depth: 24, shelfCount: 5, shelfYFracs: [0.10, 0.30, 0.52, 0.70, 0.90], estimated: true},
    layout: {type: 'workbench', sections: [{id: 'wall', label: 'Wall', place: 'wall', rows: [0, 1]}, {id: 'bench', label: 'Bench', place: 'bench', rows: [2, 3, 4]}]},
    safetyNotes: [
      'Paint, solvents, and adhesives live on the upper shelf, above kid reach.',
      'Sharp tools hang on the pegboard or sit in drawers, never loose on the bench where small hands explore.'
    ],
    productNeeds: [
      {type: 'hook-rack', qty: 1, purpose: 'Outline a visible pegboard home for every hand tool', targetZone: 'Pegboard wall', maxDims: null, priority: 'high'},
      {type: 'drawer-organizer', qty: 2, purpose: 'Sort screws and fasteners by size into labeled compartments', targetZone: 'Bench drawers', maxDims: {w_in: 14, h_in: 3, d_in: 20}, priority: 'high'},
      {type: 'clear-bin', qty: 2, purpose: 'Corral safety gear and cords below the bench', targetZone: 'Below the bench', maxDims: {w_in: 20, h_in: 12, d_in: 22}, priority: 'nice'},
      {type: 'label-set', qty: 1, purpose: 'Label drawers, jars, and bins so parts return to the right spot', targetZone: 'Every zone', maxDims: null, priority: 'nice'}
    ],
    existingLede: 'The pegboard, shelf, and drawers already cover every zone this plan needs. They are just underused.',
    existing: [
      {icon: 'hook', title: 'Empty pegboard', detail: 'Hang the tools you reach for weekly, one spot each.'},
      {icon: 'up', title: 'Upper shelf', detail: 'Becomes the single chemicals-and-adhesives zone.'},
      {icon: 'drawer', title: 'Bench drawers', detail: 'Take the small parts once they are compartmentalized.'},
      {icon: 'down', title: 'Space below the bench', detail: 'Stores the heavy tools at a safe lifting height.'}
    ],
    dontBuy: 'Skip the rolling tool chest for now. Empty the bench and use the drawers you have first, and buy storage only for what remains.',
    steps: [
      {task: 'Clear the bench surface completely', time: '15 min', why: 'The bench must end the day as a work area, so it starts the plan empty.'},
      {task: 'Sort tools into keep, fix, and donate piles', time: '15 min', why: 'Duplicates and broken tools take space the working set needs.'},
      {task: 'Hang hand tools on the pegboard, one spot each', time: '15 min', why: 'A visible outlined home means the right tool is a reach, not a search.'},
      {task: 'Group paint, solvents, and adhesives on the upper shelf', time: '10 min', why: 'Chemicals stay high, together, and away from the work surface.'},
      {task: 'Sort screws and fasteners into compartments by size', time: '20 min', why: 'Small parts are only findable when size does the sorting.'},
      {task: 'Coil cords and pair batteries with their chargers', time: '10 min', why: 'One slot per cord ends the tangle for good.'},
      {task: 'Store heavy power tools below the bench', time: '10 min', why: 'Low storage is safe lifting and leaves the surface clear.'},
      {task: 'Label every drawer, jar, and bin', time: '10 min', why: 'Labels keep parts returning to the same home after every project.'},
      {task: 'Take a final photo', time: '2 min', why: 'This helps track progress and compare before / after.'}
    ],
    time: '90–120 min',
    cost: '$0 / $35–70'
  };
}

const SCENARIO_FNS = {
  pantry:  pantryScenario,
  cabinet: cabinetScenario,
  closet:  closetScenario,
  walkin:  walkinScenario,
  garage:  garageScenario,
  laundry: laundryScenario,
  kids:    kidsScenario,
  attic:   atticScenario,
  drawers: drawersScenario,
  junk:    junkScenario,
  bathroom: bathroomScenario,
  linen:   linenScenario,
  fridge:  fridgeScenario,
  dresser: dresserScenario,
  workbench: workbenchScenario,
  other:   otherScenario
};

/* The note for a home with children when the sample has none of its own. It
   used to say heavy things are kept on upper shelves, the opposite of the rule
   every plan follows (nothing heavy above eye level). */
const KIDS_SAFETY_NOTE = 'In a home with children, cleaners, medicine and sharp things belong up high or behind a latch.';

/* ---------- Goal-based adaptations ---------- */

function applyGoal(plan, goal) {
  if (!goal) return;

  switch (goal) {
    case 'kid':
      if (!plan.safetyNotes.some(n => /kid|child/i.test(n))) {
        plan.safetyNotes.push(KIDS_SAFETY_NOTE);
      }
      // Tag lower-shelf items as kid-accessible. The floor is 1, not 0: on a
      // two-level plan (an overhead rack, an under-bed bay) "the bottom two"
      // is every zone, which marked the whole space kid-reachable.
      plan.map.forEach(m => {
        if (m.shelfIndex >= Math.max(1, plan.geometry.shelfCount - 2)) {
          m.items.forEach(it => {
            if (!it.flags.includes('kid-frequent')) it.flags.push('kid-frequent');
          });
        }
      });
      break;

    case 'minimal':
      plan.summary += ' The goal is a clean, minimal look with fewer visible items and calmer shelf lines.';
      // Reduce items per zone to 2
      plan.map.forEach(m => {
        if (m.items.length > 2) m.items = m.items.slice(0, 2);
        m.zone = m.zone.split(' · ').slice(0, 2).join(' · ');
      });
      plan.opportunities.push('Fewer visible categories per shelf creates a calmer, minimal look.');
      break;

    case 'capacity':
      plan.summary += ' The priority is maximizing every inch of available storage capacity.';
      plan.opportunities.push('Shelf risers and stacking bins double the usable space in each zone.');
      plan.opportunities.push('Vertical gaps between items and the shelf above are recoverable space.');
      // Bump shelf-riser priority
      plan.productNeeds.forEach(p => {
        if (p.type === 'shelf-riser') p.priority = 'high';
      });
      break;

    case 'clutter':
      plan.summary += ' The focus is reducing visual clutter so the space looks calm and controlled.';
      plan.opportunities.push('Opaque bins and baskets hide visual noise while keeping items accessible.');
      plan.opportunities.push('Matching container colors and sizes creates a uniform, tidy look.');
      // Swap clear-bin recs to basket where applicable
      plan.productNeeds.forEach(p => {
        if (p.type === 'clear-bin') {
          p.type = 'basket';
          // "Keep backstock visible and contained" must not become
          // "...contained and contained"; collapse the pair instead.
          p.purpose = /contained/i.test(p.purpose)
            ? p.purpose
                .replace(/\bvisible\s+and\s+contained\b/gi, 'contained')
                .replace(/\bcontained\s+and\s+visible\b/gi, 'contained')
                .replace(/\s{2,}/g, ' ').trim()
            : p.purpose.replace(/visible|see\b/gi, 'contained');
        }
      });
      break;

    case 'own':
      // Drop product needs to essentials
      plan.productNeeds = plan.productNeeds.filter(p => p.priority === 'high').slice(0, 2);
      plan.cost = '$0';
      plan.dontBuy = 'This plan uses only what you already own. No purchases required.';
      break;

    case 'find':
      plan.opportunities.push('Clear labels on every zone cut search time to near zero.');
      // Ensure label-set is in the list and high priority
      if (!plan.productNeeds.some(p => p.type === 'label-set')) {
        plan.productNeeds.push({type: 'label-set', qty: 1, purpose: 'Label every zone for instant identification', targetZone: 'Every zone', maxDims: null, priority: 'high'});
      } else {
        plan.productNeeds.forEach(p => { if (p.type === 'label-set') p.priority = 'high'; });
      }
      break;

    case 'shop':
      // Bump all product needs to high priority
      plan.productNeeds.forEach(p => { p.priority = 'high'; });
      break;

    // 'unsure' and other goals: no special adaptation, base scenario is fine
  }
}

/* ---------- Household-based adaptations ---------- */

// The wizard stores presence as 'yes'/'no' strings; the API context uses
// booleans. Normalize both — a string 'no' must never read as "present".
function isPresent(v) {
  return v === true || v === 'yes';
}

/* ---------- hazard zones ----------

   The analysis path has this rule enforced against the model
   (checkInvariants in supabase/functions/_shared/planSchema.js): with a young
   child in the house, a chemical or sharp item may not sit within reach
   without a barrier, and a row the plan flags as restricted may not also be
   the row a child is sent to. These plans are written by us rather than by a
   model, so nothing was checking them at all — and five of the sixteen put
   hazards in a toddler's reach with the plan saying nothing: cleaning sprays
   and detergent in the laundry, garden tools on the garage floor, sharp tools
   in the junk drawer, fasteners in the bench drawers.

   Two of them said something worse than nothing. The laundry's lower shelf
   and the garage's lower shelf were flagged `kid-safe` — the green badge —
   while their own reason said "should be out of reach for small children".
   Both are fixed in the scenario data; this pass is what stops the next one,
   and covers every scenario rather than the two that were found.

   Zone-based rather than height-based, unlike the validator, and that is
   deliberate: the model reports a real measured geometry, while these
   scenarios carry an estimate that the client later rescales to whatever the
   user measured (normalizeGeometry in js/plan.js). A rule that read inches
   here would be reasoning about a unit that does not exist yet. What a zone
   HOLDS, and what the plan has already said about it, both survive that
   rescaling. */
export const HAZARD_ITEM_FLAGS = ['chemical', 'sharp'];
/* The wizard's age bands that fall inside the validator's 0-9 rule
   (KID_AGE_YEARS in js/wizard-data.js: Baby 0-1, Toddler 1-4, Big kid 5-12,
   Teen 13-17). Duplicated rather than imported for the same reason the
   validator duplicates evenShelfFracs — that module is shared with Deno and
   cannot be reached from here — and pinned to the server's own constant by a
   parity test in tests/plan-schema.test.mjs. */
export const YOUNG_KID_BANDS = /^(baby|toddler|big kid)$/i;

const hazardNames = (row) => (row.items || [])
  .filter(it => it && (it.flags || []).some(f => HAZARD_ITEM_FLAGS.includes(f)))
  .map(it => it.name)
  .filter(Boolean);

const listNames = (names) => (names.length > 1
  ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  : names[0]);

function enforceHazardZones(plan, household) {
  const ages = (household && household.kids && household.kids.ages) || [];
  // An age nobody gave is not evidence of an older child — the same reading
  // the validator takes.
  const young = !ages.length || ages.some(a => YOUNG_KID_BANDS.test(String(a || '').trim()));

  (plan.map || []).forEach(row => {
    const hazards = hazardNames(row);
    if (!hazards.length) return;
    row.safety = row.safety || { flag: null, why: null };

    /* A zone holding a hazard is never the kid-safe one, at any age. The
       badge is a positive claim — "your child may help themselves here" —
       and it was printed over cleaning sprays and a hot iron. */
    if (row.safety.flag === 'kid-safe') {
      row.safety = {
        flag: 'lock-or-latch',
        why: `${listNames(hazards)} live here, so this zone needs a latch rather than open access.`,
      };
      return;
    }
    if (!young) return;

    /* `keep-high` is not something a drawer or a cupboard can deliver: the
       row is where it is, and telling somebody to keep the knife drawer high
       is advice about furniture they do not have. Where the plan reached for
       it on an enclosed surface, the barrier it meant is a latch. Everywhere
       else the plan has already decided, and this leaves it alone. */
    const enclosed = row.surface === 'drawer' || row.surface === 'door';
    if (row.safety.flag && !(enclosed && row.safety.flag === 'keep-high')) return;

    /* One resolution, matching the validator's: a hazard the plan leaves
       within reach needs a barrier. "Keep high" on a row that keeps them low
       describes the plan we did not write — the placement is what is
       dangerous, so the badge has to be about the placement. The wording
       carries what a latch means on open shelving. */
    row.safety = {
      flag: 'lock-or-latch',
      why: enclosed
        ? `${listNames(hazards)} are in reach here, so latch this one while the children are small.`
        : `${listNames(hazards)} are in reach here: latch this zone, or move them above a small child's reach.`,
    };
  });
}

/* The same mismatch without a young child in the house. enforceHazardZones
   only runs for one, so every other household kept `keep-high` on a drawer:
   a rolling tool chest, which has no high level at all, showed "keep high"
   on the paint in its top drawer, and the kitchen drawers on their sharp
   tools. Runs after the household pass, so a young child's row keeps the
   wording that pass gave it, and before the pet pass, so "pets" becomes the
   animal and the cat caveat, written for a height claim, stays off a latch. */
function latchEnclosedKeepHigh(plan, household) {
  const petsPresent = isPresent(household && household.pets && household.pets.present);
  (plan.map || []).forEach(row => {
    if (!row.safety || row.safety.flag !== 'keep-high') return;
    if (row.surface !== 'drawer' && row.surface !== 'door') return;
    const hazards = hazardNames(row);
    const what = hazards.length ? listNames(hazards) : 'These items';
    const [where, noun] = row.surface === 'drawer' ? ['in this drawer', 'A drawer'] : ['on this door', 'A door'];
    row.safety = {
      flag: 'lock-or-latch',
      why: `${what} live ${where}. ${noun} cannot be kept up high, so latch it ${petsPresent ? 'to keep the pets out' : 'instead'}.`,
    };
  });
}

const KID_WORDS = /kid|child|little hands|small hands/i;

/* Kid-phrase rewrites, applied before the sentence-level scrub. Deleting
   whole sentences was how the garage's chemical warning became "Placed here
   for easy, safe access." for any household without kids: the warnings name
   children AND pets (and the hazard itself) in one sentence, so the hazard
   rationale went down with the kid mention. Each rule keeps the sentence and
   removes only the kid reference — naming pets when the household has them,
   falling back to neutral phrasing when it doesn't. */
/** @type {[RegExp, string, string][]} */
const KID_PHRASES = [
  // Most specific first. This one is mid-sentence ("...placed above kid reach
  // or behind latched containers"), so the generic trailing rule below would
  // leave "are placed or behind latched containers."
  [/above kid reach or behind/gi, 'up high or behind', 'up high or behind'],
  // longer patterns first, so "children and pets" wins over "children"
  [/(?:well )?above kid and pet reach/gi, 'well above pet reach', 'up high, out of easy reach'],
  [/away from kid and pet reach/gi, 'away from pet reach', 'out of easy reach'],
  [/away from (?:children|kids) and pets/gi, 'away from pets', 'out of easy reach'],
  [/out of reach for children and pets/gi, 'out of reach of pets', 'out of easy reach'],
  [/,? out of reach for children/gi, '', ''],
  [/,? and kid snacks stay within reach/gi, '', ''],
  [/ and kids’ toys/gi, '', ''],
  [/guests and kids/gi, 'guests', 'guests'],
  [/, kid-safe(?= items)/gi, '', ''],
  [/, behind a latch if small kids are in the house/gi, '', ''],
  [/, out of low drawers kids open/gi, '', ''],
  [/,? above kid reach/gi, '', ''],
  [/ where small hands explore/gi, '', ''],
];

function dekidText(text, petsPresent) {
  let t = String(text || '');
  for (const [re, withPets, without] of KID_PHRASES) t = t.replace(re, petsPresent ? withPets : without);
  if (KID_WORDS.test(t)) {
    // anything a phrase rule doesn't cover is a purely-kid sentence: drop it
    t = t.split(/(?<=[.!])\s+/).filter(s => !KID_WORDS.test(s)).join(' ');
  }
  return t.trim();
}

/* Which animal lives here was asked, stored, forwarded to the model — and
   read by nothing. It matters twice.

   It changes the wording: "out of reach of pets" is what a template says;
   "out of the dog's reach" is what a plan that listened says.

   It also changes whether the placement is true. Half this app's hazard
   rationales are height arguments — chemicals on the top shelf, "well above
   pet reach". That is a control for a dog and no control at all for a cat,
   which will be on the top shelf by dinnertime. Telling a cat owner their
   solvents are safe because they are high is the same class of mistake as
   the mobility swap: asserting a safety property the arrangement does not
   have. So for a cat household the height claim is not repeated — the row
   says what actually contains a cat, which is a closed door or a latch. */
const PET_NOUN = { Dog: ['dog', 'dogs'], Cat: ['cat', 'cats'] };

function petVocabulary(types) {
  const named = types.filter(t => PET_NOUN[t]);
  if (named.length !== 1) return null;   // "Other", or a mixed household: stay generic
  const [one, many] = PET_NOUN[named[0]];
  // No replacement contains the word it matched, so the rules cannot cascade.
  return [
    [/\bpet reach\b/gi, `${one} reach`],
    [/\bpets\b/gi, many],
    [/\bpet\b(?!-)/gi, one],
  ];
}

/* Height claims about the animal, rewritten into the thing that is actually
   true. Longest first, and each replacement drops the phrase it matched, so
   nothing re-matches. Claims about children survive intact — the top shelf
   IS out of a toddler's reach; it is only the cat half that was never true. */
/** @type {[RegExp, string][]} */
const CAT_PHRASES = [
  /* An imperative keeps its verb — swallowing "Keep" left the row reading
     "…are toxic. behind a door or latch." A declarative sentence gets advice
     rather than a swapped claim: "are on the top shelf, behind a door or
     latch" would assert a latch the plan has no idea exists. */
  [/out of reach for (children|kids) and (?:cat|pet)s\b/gi,
    'out of reach for $1; a cat can reach any shelf, so they need a door or latch'],
  [/away from (children|kids) and (?:cat|pet)s\b/gi,
    'away from $1; a cat can reach any shelf, so they need a door or latch'],
  [/\b(Keeps?|Stored?|Store|keeps?|stored?|store)\s+(?:well\s+)?(?:above|away from) kid and (?:cat|pet)s? reach\b/g,
    '$1 above kid reach, and behind a door or latch'],
  [/\b(Keeps?|Stored?|Store|keeps?|stored?|store)\s+(?:well\s+)?(?:above|away from|out of) (?:cat|pet)s? reach\b/g,
    '$1 behind a door or latch'],
  [/\b(?:well )?(?:above|away from) kid and (?:cat|pet)s? reach\b/gi,
    'above kid reach, and behind a door or latch'],
  [/\b(?:well )?(?:above|away from|out of) (?:cat|pet)s? reach\b/gi, 'behind a door or latch'],
  [/,? out of reach (?:of|for) (?:cat|pet)s\b/gi,
    '; a cat can reach any shelf, so they need a door or latch'],
];

function applyPets(plan, household) {
  const pets = household && household.pets;
  if (!isPresent(pets && pets.present)) return;
  const types = Array.isArray(pets.types) ? pets.types.filter(t => typeof t === 'string') : [];
  if (!types.length) return;

  const rules = petVocabulary(types);
  if (rules) {
    const fix = (t) => rules.reduce((acc, [re, to]) => String(acc || '').replace(re, to), t);
    plan.summary = fix(plan.summary);
    plan.safetyNotes = (plan.safetyNotes || []).map(fix);
    plan.problems = (plan.problems || []).map(fix);
    plan.opportunities = (plan.opportunities || []).map(fix);
    plan.steps = (plan.steps || []).map(s => ({ ...s, task: fix(s.task), why: fix(s.why) }));
    (plan.map || []).forEach(m => {
      m.why = fix(m.why);
      if (m.safety && m.safety.why) m.safety.why = fix(m.safety.why);
    });
    // the shopping list explains itself too ("Latch this zone so pets cannot
    // get into it"); targetZone is a map key, so it is left alone
    (plan.productNeeds || []).forEach(p => { p.purpose = fix(p.purpose); });
  }

  /* "Other" is the one type that cannot name itself, so the vocabulary swap
     above skips it and the plan came out byte-identical to giving no type at
     all — a chip offered, ticked, and worth nothing. We genuinely do not know
     what the animal is; what we can do is stop relying on the assumption we
     would otherwise make. Height only works on an animal that cannot climb, so
     an unknown one gets the answer that holds either way, and the note says
     which answer it gave and why. */
  if (types.includes('Other')) {
    const note = 'You told us about another kind of pet. How high an animal can get depends on the animal, '
      + 'so anything chewable or toxic here is kept behind a door or a latch rather than just up high.';
    plan.safetyNotes = plan.safetyNotes || [];
    if (!plan.safetyNotes.some(n => /another kind of pet/i.test(n))) plan.safetyNotes.push(note);
  }

  if (!types.includes('Cat')) return;
  const decat = (t) => CAT_PHRASES
    .reduce((acc, [re, to]) => String(acc || '').replace(re, to), t)
    .replace(/\s+/g, ' ').trim();
  plan.summary = decat(plan.summary);
  plan.safetyNotes = (plan.safetyNotes || []).map(decat);
  plan.problems = (plan.problems || []).map(decat);
  plan.opportunities = (plan.opportunities || []).map(decat);
  plan.steps = (plan.steps || []).map(s => ({ ...s, task: decat(s.task), why: decat(s.why) }));
  (plan.productNeeds || []).forEach(p => { p.purpose = decat(p.purpose); });
  const caveat = 'A cat can get to any shelf, so height is not what keeps this closed. A door or a latch is.';
  (plan.map || []).forEach(m => {
    m.why = decat(m.why);
    if (!m.safety || !m.safety.why) return;
    m.safety.why = decat(m.safety.why);
    // only when the row does not already say it — the phrase rules above
    // often turn the height claim into exactly this advice
    if (m.safety.flag === 'keep-high' && !/door or latch/i.test(m.safety.why)) {
      m.safety.why = (m.safety.why + ' ' + caveat).trim();
    }
  });

  /* The rewrites above only fire where the plan happened to make a height claim
     about the animal, and a household with both a dog and a cat does not even
     get the vocabulary swap — "pets" is the right word when there are two kinds.
     So a Dog + Cat plan came out identical to naming no type at all, which is
     the same defect as "Other", reached by a different route. The one thing
     that is true of every cat household is worth saying outright. */
  if (!plan.safetyNotes.some(n => /door or a latch|door or latch/i.test(n))) {
    plan.safetyNotes.push('A cat can get to any shelf, so anything chewable or toxic here is kept behind a door or a latch rather than just up high.');
  }
}

function applyHousehold(plan, household) {
  const kidsPresent = isPresent(household && household.kids && household.kids.present);

  // Safety content fires ONLY when relevant: the base scenarios are written
  // for a family household, so when no kids are in the picture the
  // kid-specific notes, flags, and placement reasons must come out — a
  // no-kid household seeing "so small hands can reach them" is a bug. That
  // covers every user-visible field: zone labels, item lists, and category
  // chips leaked "Kid snacks" long after safetyNotes were being filtered.
  // Exception: the Kids' storage space is about kids by definition.
  if (!kidsPresent && !/kids/i.test(plan.spaceType || '')) {
    const petsPresent = isPresent(household && household.pets && household.pets.present);
    const scrub = (s) => dekidText(s, petsPresent);
    // NB: never `scrub(x) || x` — when the scrub empties a field it is
    // because every sentence in it was about kids, and falling back to the
    // original puts exactly the text we just removed back on screen.
    plan.summary = scrub(plan.summary);
    plan.safetyNotes = (plan.safetyNotes || []).map(scrub).filter(Boolean);
    plan.problems = (plan.problems || []).map(scrub).filter(Boolean);
    plan.opportunities = (plan.opportunities || []).map(scrub).filter(Boolean);
    plan.categories = (plan.categories || []).filter(c => !KID_WORDS.test(c));
    (plan.map || []).forEach(m => {
      m.items = (m.items || []).filter(it => !KID_WORDS.test(it && it.name || ''));
      m.zone = String(m.zone || '').split(' · ').filter(seg => !KID_WORDS.test(seg)).join(' · ')
        || (m.items.length ? m.items.map(i => i.name).slice(0, 3).join(' · ') : 'Flexible space');
      m.why = scrub(m.why) || 'Placed here for easy, safe access.';
      if (!m.safety) return;
      if (m.safety.flag === 'kid-safe') {
        m.safety = { flag: null, why: null };
      } else if (KID_WORDS.test(m.safety.why || '')) {
        // keep-high / lock-or-latch flags exist because the items are
        // hazardous, not because of who lives here — the flag stays, only
        // the kid reference in its reason goes.
        m.safety.why = scrub(m.safety.why)
          || (m.safety.flag === 'lock-or-latch'
            ? 'Keep this zone latched or locked.'
            : 'Keep these items up high, out of easy reach.');
      }
    });
    plan.steps = (plan.steps || []).filter(st => {
      const task = scrub(st.task);
      if (!task) return false;
      st.task = task;
      st.why = scrub(st.why);
      return true;
    });
    plan.existingLede = scrub(plan.existingLede);
    (plan.existing || []).forEach(e => { e.detail = scrub(e.detail); });
    plan.dontBuy = scrub(plan.dontBuy);
    // A latch is for children OR animals. Dropping it for a pet household
    // left the zone still saying "stay latched away from pets" with nothing
    // in the plan that provides the latch.
    plan.productNeeds = (plan.productNeeds || []).map(p => {
      if (p.type !== 'safety-latch') return p;
      if (!KID_WORDS.test(p.purpose || '')) return p;
      if (!petsPresent) return null;
      return { ...p, purpose: scrub(p.purpose) || 'Latch this zone so pets cannot get into it' };
    }).filter(Boolean);
    (plan.map || []).forEach(m => {
      (m.items || []).forEach(it => {
        it.flags = (it.flags || []).filter(f => f !== 'kid-frequent');
      });
    });
  }

  if (!household) return;

  // Kids present
  if (kidsPresent) {
    /* First, before anything reads the flags below it. The kid-safe zone is
       picked from the rows that carry no flag of their own, so a hazard row
       wrongly flagged kid-safe would satisfy that check and suppress a real
       one — and a hazard row this pass has just flagged is correctly no
       longer a candidate for it. */
    enforceHazardZones(plan, household);
    if (!plan.safetyNotes.some(n => /kid|child/i.test(n))) {
      plan.safetyNotes.push(KIDS_SAFETY_NOTE);
    }
    // Ensure at least one kid-safe zone — but never by overwriting a hazard
    // flag. map[len-2] is the chemicals caddy in the bathroom scenario, so
    // the old unconditional write put a green "kid safe" badge on the
    // cleaning sprays for exactly the households that need the latch
    // warning. Pick the lowest row that carries no flag of its own.
    const hasKidSafe = plan.map.some(m => m.safety.flag === 'kid-safe');
    if (!hasKidSafe && plan.map.length >= 2) {
      const lower = lowestUnflaggedZone(plan.map);
      if (lower) lower.safety = {flag: 'kid-safe', why: 'Lower zones stay kid-accessible and free of hazards.'};
    }
    // Add safety latch recommendation for chemical spaces
    const hasChemicals = plan.map.some(m => m.items.some(it => it.flags.includes('chemical')));
    if (hasChemicals && !plan.productNeeds.some(p => p.type === 'safety-latch')) {
      plan.productNeeds.push({type: 'safety-latch', qty: 1, purpose: 'Lock shelves containing chemicals away from children', targetZone: 'Top shelf', maxDims: null, priority: 'high'});
    }
  }

  // Pets present
  if (isPresent(household.pets && household.pets.present)) {
    plan.safetyNotes.push('With pets in the household, keep pet food and treats in sealed containers to prevent access.');
    // Add pet note to applicable spaces
    const petSpaces = new Set(['pantry', 'garage', 'laundry', 'other']);
    const spaceKey = plan.spaceType.toLowerCase();
    if (petSpaces.has(spaceKey) || spaceKey.includes('pantry') || spaceKey.includes('garage') || spaceKey.includes('laundry')) {
      plan.opportunities.push('Designate a specific zone for pet food and supplies, away from human food and chemicals.');
    }
  }

  applyKidAges(plan, household);
  applyMobility(plan, household.mobility);
}

/* ---------- Kid ages ----------
   The wizard asks how old the children are and offers four bands. Nothing read
   the answer: applyHousehold branched on `kids.present` and no further, so a
   household with a baby and one with a teenager got byte-identical plans while
   the Review screen echoed the age back. Four options, one behaviour.

   And the ages matter more than presence does. What is safe and what is
   reachable are the same question asked from two different heights: a toddler
   climbs and opens things, a big kid should be able to serve themselves, and a
   teen mostly needs their own stuff not to be in everyone's way. Same shape as
   MOBILITY_RULES below — one cited step or safety line per band, never per
   selected age, so a household with three children does not get three copies of
   the same advice. */
const KID_AGE_RULES = [
  {
    match: /^baby$/i,
    note: 'With a baby in the house, the zone you use one-handed matters most: keep everyday things at waist height on the side you carry from.',
    cite: 'You told us there is a baby at home.',
  },
  {
    match: /^toddler$/i,
    task: 'Move anything breakable or hazardous above 48 inches, and latch what stays low',
    why: 'A toddler climbs and opens things, so height is the only reliable barrier at this age.',
    cite: 'You told us there is a toddler at home.',
  },
  {
    match: /^big kid$/i,
    task: 'Put the things they get for themselves on the lowest safe level, fronts facing out',
    why: 'What a child can reach unaided is what they will put back without being asked.',
    cite: 'You told us there is a big kid at home.',
  },
  {
    match: /^teen$/i,
    task: 'Give their own things one labeled zone they control, and leave it to them',
    why: 'A shared space works when everyone owns a piece of it outright.',
    cite: 'You told us there is a teenager at home.',
  },
];

function applyKidAges(plan, household) {
  const ages = (household && household.kids && household.kids.ages) || [];
  if (!isPresent(household && household.kids && household.kids.present) || !ages.length) return;
  for (const rule of KID_AGE_RULES) {
    if (!ages.some(a => rule.match.test(String(a || '').trim()))) continue;
    if (rule.note) {
      plan.safetyNotes = plan.safetyNotes || [];
      if (!plan.safetyNotes.includes(rule.note)) plan.safetyNotes.push(rule.note);
      continue;
    }
    if (plan.steps.some(s => s.task === rule.task)) continue;
    plan.steps.push({ task: rule.task, time: '10 min', why: `${rule.cite} ${rule.why}`, _p: true, cite: rule.cite.replace(/\.$/, '') });
  }
}

/* ---------- Mobility ----------
   All three answers used to collapse into one branch that pushed a note and
   changed nothing. The first fix for that rearranged the shelf map — moving
   everyday contents out of a hard-to-reach band and swapping long-cycle
   storage in — and then described what it had done.

   That design kept producing claims the plan could not back. Two rounds of
   review found: solvents moved down toward child height with their warning
   left behind on the shelf they left; heavy luggage moved to the floor to
   answer "bending is difficult"; first-aid overflow chosen as the thing to
   put on the floor; a note telling a user with a toddler that the shelf
   holding the solvents "still holds things you use regularly" and that a
   rolling cart would bring it into reach; "everything is already within
   reach" printed on a ceiling rack and on under-bed drawers; and a kid-safe
   badge on a floor zone silently blocking the whole thing.

   The through-line is that every one of those came from the engine either
   MOVING things it could not reason about, or ASSERTING a state it had not
   verified. It has the zone labels and the item flags; it does not know
   which of a user's belongings they touch daily, how heavy a "large
   container" is, or how high off the ground this particular unit sits.

   So it no longer does either. Each answer contributes one cited, actionable
   step — an instruction to the person standing in the room, who does know
   those things — plus the vocabulary changes that are true regardless of
   layout. Nothing is rearranged and nothing is claimed about a zone. */
/* The plan does not move a user's belongings for a mobility answer — it has
   no way to know what they touch daily or how high the unit hangs. What it
   must not do is keep telling them a level is easy to get to when they have
   just said it is not: a garage map told a wheelchair user that bulky gear
   "stores best on the lowest level where it is easy to grab and return". The
   placement is still right — low is where weight belongs — so only the claim
   about ease is rewritten, never the position. */
const EASE_OF_ACCESS = [
  [/ where it is easy to grab and return\b/gi, ', which is where its weight belongs, though it is not the easiest level for you to reach'],
  [/ where they are easy to grab and return\b/gi, ', which is where their weight belongs, though it is not the easiest level for you to reach'],
];

/** @type {{match: RegExp, task: string, why: string, cite: string, rewrite?: [RegExp, string][]}[]} */
const MOBILITY_RULES = [
  {
    match: /limited.?reach/i,
    task: 'Move anything you reach for weekly off the top level, down to where you can get it flat-footed',
    why: 'The top level is the one that costs you a stool or a stretch, so it should hold only what you want a few times a year.',
    cite: 'You told us reaching high is difficult.',
  },
  {
    match: /avoid.?bending/i,
    task: 'Move anything you reach for weekly up off the floor, to between knee and waist height',
    why: 'Knee-to-waist is the band you can work from standing, and it is also the safest height to lift from.',
    cite: 'You told us bending is difficult.',
    // "Heavy items on the lowest shelf" is right for lifting and wrong for
    // bending; knee-to-waist is the compromise that serves both.
    rewrite: /** @type {[RegExp, string][]} */ ([[/\b(?:on|to) the (?:lowest|bottom) shelf\b/gi, 'between knee and waist height'],
      [/\blowest shelf\b/gi, 'knee-to-waist zone'],
      ...EASE_OF_ACCESS]),
  },
  {
    match: /wheelchair/i,
    task: 'Keep everything you use weekly between 15 and 48 inches from the floor, the seated reach band',
    why: 'Above and below that band needs a helper or a grabber, so keep those levels for things you need a few times a year.',
    cite: 'You told us this space is used from a wheelchair.',
    rewrite: /** @type {[RegExp, string][]} */ ([[/\b(?:on|to) the (?:lowest|bottom) shelf\b/gi, 'within seated reach'],
      [/\bstep stool\b/gi, 'reacher grabber'],
      ...EASE_OF_ACCESS]),
  },
];

function applyMobility(plan, mobility) {
  const needs = (mobility || []).filter(m => typeof m === 'string');
  const rules = MOBILITY_RULES.filter(r => needs.some(n => r.match.test(n)));
  if (!rules.length) return;
  for (const rule of rules) {
    if (plan.steps.some(s => s.task === rule.task)) continue;
    plan.steps.push({ task: rule.task, time: '10 min', why: `${rule.cite} ${rule.why}`, _p: true });
  }
}

/* The vocabulary changes run again after applyAnswers, because the prefs and
   toggles add their own "move heavy items to the lowest shelf" step long
   after applyHousehold has finished — which is how a plan came to say
   "seated reach is roughly 15 to 48 inches" and "move heavy items to the
   lowest shelf" on the same page. */
function rewriteMobilityLanguage(plan, mobility) {
  const needs = (mobility || []).filter(m => typeof m === 'string');
  for (const rule of MOBILITY_RULES) {
    if (!rule.rewrite || !needs.some(n => rule.match.test(n))) continue;
    const fix = (t) => rule.rewrite.reduce((acc, [re, to]) => String(acc || '').replace(re, to), t);
    plan.steps = (plan.steps || []).map(s => ({ ...s, task: fix(s.task), why: fix(s.why) }));
    plan.safetyNotes = (plan.safetyNotes || []).map(fix);
    plan.opportunities = (plan.opportunities || []).map(fix);
    (plan.map || []).forEach(m => {
      m.why = fix(m.why);
      if (m.safety && m.safety.why) m.safety.why = fix(m.safety.why);
    });
  }
}

/* ============================================================
   Public API
   ============================================================ */

/* What the setup itself settles, once every step and row is in. */
function finishPlan(plan, setupId) {
  /* "Take a final photo" closes the scenario's own list, and the steps the
     answers added used to follow it. */
  const photo = plan.steps.findIndex((s) => /\bfinal photo\b/i.test(s.task));
  if (photo >= 0) plan.steps.push(...plan.steps.splice(photo, 1));

  if (setupId === 'underbed') {
    // Two bays under a bed: no top to stand a tray on, and no bottom drawer.
    const bays = (t) => String(t)
      .replace(/^Box off-season overflow at the back of the bottom drawer$/, 'Box off-season overflow behind the rest in the back bay')
      .replace(/\b(to|of) the bottom drawer\b/gi, '$1 the back bay')
      .replace(/^Set one tray on top for pocket contents$/, 'Set one tray at the front for small things')
      .replace(/^A defined landing spot keeps the surface from becoming a pile\./, 'One spot for small things keeps them out of the clothes.')
      .replace(/\blow, where the deep drawer fits them\b/, 'at the back, where they are not in the way');
    plan.steps = plan.steps.map((s) => ({ ...s, task: bays(s.task), why: bays(s.why) }));
  }

  // The freezer is above the fridge on this one, so the plan lists it first.
  if (setupId === 'topfreezer') {
    const at = plan.map.findIndex((m) => m.level === 'Freezer');
    if (at > 0) {
      plan.map.unshift(...plan.map.splice(at, 1));
      plan.map.forEach((m, i) => { m.shelfIndex = i; });
      plan.geometry.shelfYFracs = [0.10, 0.34, 0.50, 0.66, 0.74, 0.86];
    }
  }
}

/**
 * Returns a raw plan object for the given space type, ready to pass
 * through normalizeAi().  Adapts based on goal, household, and — when the
 * full wizard answer set is provided — every preference, toggle, budget,
 * effort level, and measurement the user gave (see js/personalize.js).
 *
 * @param {string} spaceType  - space id: pantry, cabinet, closet, garage, attic, laundry, kids, other
 * @param {string|null} goal  - goal id: find, clutter, own, capacity, kid, minimal, shop, unsure
 * @param {object|null} household - { kids:{present}, pets:{present}, mobility:[] }
 * @param {object|null} answers - { prefs[], budget, effort, toggles{}, dims } from the wizard
 * @param {string|null} setupId - the setup card the user chose (SETUP_TYPES id).
 *        The scenario supplies the CONTENT; the setup supplies the STRUCTURE.
 *        Passing it re-projects the plan onto the levels that setup actually
 *        has, so an overhead rack stops being described as a 5-shelf unit
 *        with a floor. Omit it and the scenario's own shape stands.
 */
export function getDemoScenario(spaceType, goal, household, answers, setupId) {
  const fn = SCENARIO_FNS[spaceType] || SCENARIO_FNS.other;
  const plan = fn(setupId);

  // Structure first: goal/household/answers all reason about the zone list
  // (kid-safe placement, per-zone effort padding, category edits), so they
  // have to see the setup's real zones rather than the scenario's.
  /* Only re-project when the scenario's own shape disagrees with the setup's.
     15 of the 33 setups already line up (a reach-in pantry really is
     `shelves`, a walk-in closet really is `walkin-u`), and those scenarios
     are hand-written for that shape — the walk-in closet's wall-by-wall rod
     zones are better than any template could generate. Rewriting them would
     trade specific content for generic content. Only the 18 that disagree
     get restructured. */
  const archetype = setupId && SETUP_ARCHETYPE[setupId];
  const scenarioArchetype = SCENARIO_ARCHETYPE[spaceType];
  // No answers at all is the landing page's sample, which describes no one's space.
  const sample = !answers;
  const sized = answers && answers.dimsMeasured === false ? (answers.dimsFromScan ? 'photos' : 'typical') : 'measured';
  if (archetype && archetype !== scenarioArchetype) {
    projectOntoArchetype(plan, archetype, setupId, {
      dims: answers && answers.dims,
      metric: !!(answers && answers.metric),
      sourceArchetype: scenarioArchetype,
      sample, sized,
    });
  } else if (archetype) {
    // Shape already agrees; still replace the hardcoded opening claim about
    // the furniture's size with what the user actually measured.
    plan.summary = rewriteOpening(plan.summary, describeSetup({
      archetype, setupId, dims: answers && answers.dims, levelCount: plan.map.length,
      metric: !!(answers && answers.metric), sample, sized,
    }));
    // And size the products to it: the drawer scenario's 22-inch tray was
    // written for its own 24-inch bank, and an 18-inch tower was told to
    // buy it. The projection does the same for the setups it restructures.
    fitNeedsToSpace(plan, answers && answers.dims);
  }
  /* Hoisted above applyAnswers: the citation layer needs it to avoid pinning an
     answer to a step the scrub below is about to delete. */
  const finalArchetype = archetype || scenarioArchetype;
  applyGoal(plan, goal);
  applyHousehold(plan, household);
  latchEnclosedKeepHigh(plan, household);
  // Sizing is held back until after the scrub below: it removes steps, and a
  // plan sized before that comes out under its own floor.
  if (answers) applyAnswers(plan, answers, { deferSizing: true, archetype: finalArchetype, setup: setupId });
  // Last: prefs and toggles add steps of their own, and the reach vocabulary
  // has to reach those too.
  rewriteMobilityLanguage(plan, household && household.mobility);
  applyPets(plan, household);   // same reason: prefs and toggles add their own text

  /* Last, because the three layers above inject product needs of their own —
     the kid household's safety latch hardcodes "Top shelf", which a rolling
     tool chest does not have. Runs for every plan, projected or not: some
     scenarios also ship a targetZone their own map never contained. */
  alignTargetZones(plan);

  /* Truly last. Everything above — goals, household, answers, dimensions, the
     preference handlers — appends prose, and the surface scrub used to run in
     the middle of projectOntoArchetype, so all of it escaped the one check
     meant to catch it. Running the scrub here closes that, and closes the
     second hole too: the projection is skipped whenever a setup's archetype
     already matches its scenario's, so those setups were never scrubbed at
     all. A sideboard is the clearest case — same archetype as its scenario, so
     no projection, and it was still told its shelves were 18″ deep. */
  if (finalArchetype) scrubSurfaceProse(plan, finalArchetype, setupId);

  /* After the scrub, because the scrub is the last thing that can remove a
     step and sizing has to count the list the user will actually read. It is
     given the archetype so it can vet its own candidates as it goes: scrubbing
     again afterwards would put a step-removing pass back after sizing, which is
     the bug this ordering exists to fix. */
  if (answers) sizeToEffort(plan, answers, { archetype: finalArchetype, setup: setupId });

  finishPlan(plan, setupId);

  speakAsTypical(plan);

  /* Named for the setup, not for the space. A scenario's name is a piece of
     furniture ("Kitchen cabinet", "Bathroom vanity"), and the report title, the
     3D heading, the export and the saved space all read it, so wall shelves
     were headed "Your bathroom vanity" over a summary that opened "Your
     bathroom wall shelves". Down here, after applyHousehold, which matches the
     space's own name to decide where a pet note belongs. */
  const named = setupId && SETUP_NOUN[setupId];
  if (named) plan.spaceType = named[0].charAt(0).toUpperCase() + named[0].slice(1);

  return plan;
}

/* Nothing here has seen the user's space.

   These scenarios are written in the voice of an inspection — "two baskets are
   underused and one deep bin sits near the bottom", "at least three expired
   items visible in the back row" — because they were built as stand-ins for a
   real photo analysis. Rendered without a photo they read as findings about a
   room nobody looked at, and a tester who owned neither a basket nor a deep bin
   said it was the moment they stopped trusting the parts of the plan they
   could not check.

   The guidance is good and stays exactly as specific. Only the claim changes:
   what IS true becomes what is USUALLY true. This runs on the demo path only —
   normalizeAi() handles model output, which really is derived from photos and
   keeps its observational voice. */
/* Twenty-odd distinct observational sentences live across these scenarios
   ("shoes are piled on the floor", "heavy power tools are on an upper shelf").
   Rewriting each by pattern would read worse and still miss the next one, so
   scope them once instead: the opening sentence is genuinely derived from the
   user's own measurements and stays a statement of fact; everything after it
   is introduced as what a space like theirs usually looks like. One clause,
   nothing else reworded, and no sentence left asserting something unseen. */
/* "2 baskets" -> "Baskets", "Two shallow drawers" -> "Shallow drawers". The
   leading count is the part that could only come from looking. */
const COUNT_PREFIX = /^(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+/i;
function dropCount(title) {
  const raw = String(title || '');
  const prefix = raw.startsWith('Reuse: ') ? 'Reuse: ' : '';
  const body = raw.slice(prefix.length);
  if (!COUNT_PREFIX.test(body)) return raw;
  const stripped = body.replace(COUNT_PREFIX, '');
  if (!stripped) return raw;
  return prefix + (prefix ? stripped : stripped.charAt(0).toUpperCase() + stripped.slice(1));
}

function speakAsTypical(plan) {
  if (!plan) return plan;

  /* The report renders the summary as a lede (its first sentence, which is
     derived from the user's own measurements and true) plus bullets for the
     rest. So the scoping belongs on the bullets as a heading, not inline in the
     prose — see js/screens/results.js, which reads the flag below. Leaving the
     sentences alone also keeps them readable; twenty of them across sixteen
     scenarios could not be reworded by pattern without reading worse. */

  /* The reuse lede goes entirely.

     A phrase swap was tried first and only reached the two ledes that say "You
     already have". The other fourteen assert inventory without that phrase —
     "Two fabric bins and three wall hooks are already installed", "The pegboard
     and three cardboard boxes are a starting point", "Three walls, two rods,
     and a floor run. The hardware is already here." A reader with no wall hooks
     was told three of them are installed, on a plan built without a photo.

     Counting them out one regex at a time is whack-a-mole across sixteen
     scenarios, and softening the verbs leaves the numbers, which are the claim
     (see dropCount below, which says exactly this about the cards). So the
     lede is dropped and results.js falls back to the generic sentence it
     already keeps for this purpose — "Start with what is already in the space"
     — which is true of every space and asserts nothing about this one. The
     cards underneath still say what to look for, minus their counts. */
  plan.existingLede = '';

  /* The cards under that lede kept counting things nobody counted: "Reuse: 2
     baskets", "3 cardboard boxes", "5 heavy-duty shelves". A softened lede
     over a hard inventory is not softened — the number is the claim. Drop the
     count and keep the thing, so the card still says what to look for. */
  plan.existing = (plan.existing || []).map(e => ({
    ...e,
    title: dropCount(e.title),
  }));

  /* The problems list is observational too, but as list items there is nowhere
     to put a clause. The report titles that column instead — see
     js/screens/results.js, which reads this flag. */
  plan.observed = false;
  return plan;
}
