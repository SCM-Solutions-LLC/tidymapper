/* A real French-door fridge run on the live site (2026-12-16): three photos
   (the open fridge and both doors), Sonnet 5.5, nine rows. Recovered from the
   browser after the client had normalized it, so the raw names (level, icon,
   task, time) are restored here, and the row indexes are the ones the server
   guarantees (distinct, 0 to 8): the client had collapsed the five door rows
   onto index 4, which is the bug this fixture holds shut. The layout's
   right-door section is restored for the same reason (the clamp dropped its
   rows 7 and 8). Everything else is the model's own output. */
const item = (name, size = 'm', flags = []) => ({ name, size, flags });
const row = (level, icon, zone, why, surface, items, extra = {}) => ({
  level, icon, zone, why, eye: false, surface, safety: { flag: null, why: null }, items, ...extra,
});
const map = [
  row('Top shelf', 'arrowUp', 'Dairy · Spreads · Cheese', 'Yogurt, cheese and jars stay easy to see and grab.', 'shelf',
    [item('Greek yogurt'), item('Shredded cheese'), item('Ice cream or dessert box'), item('Dairy', 's'), item('Spreads', 's')]),
  row('Middle shelf: leftovers', 'eye', 'Leftovers · Takeout boxes · Bread · Mustard or mayo jar · Orange jam jar', 'Eye level in front is where leftovers get noticed and eaten.', 'shelf',
    [item('Takeout containers'), item('Bread'), item('Mustard or mayo jar', 'm', ['fragile']), item('Orange jam jar', 's', ['fragile']), item('Leftovers', 's')], { eye: true }),
  row('Lower shelf: drinks', 'alignCenter', 'Beer cans · Sparkling water · Eggs', 'Heavy drink packs sit low, and eggs stay together in their bin.', 'shelf',
    [item('Modelo Especial cans', 'm', ['heavy']), item('Sparkling water box', 'm', ['heavy']), item('Eggs')]),
  row('Crisper drawers', 'archive', 'Potatoes · Carrots · Produce', 'Crispers hold humidity, so produce lasts longer.', 'drawer',
    [item('Potatoes'), item('Carrots'), item('Produce', 's')]),
  row('Left door: top rack', 'door', 'Butter · Cream cheese', 'Small dairy items fit the warmer top door rack.', 'door',
    [item('Butter', 's'), item('Cream cheese', 's')]),
  row('Left door: middle rack', 'door', 'Salsa · Chili sauce · Pickles', 'Jars of sauces and pickles are grouped by use.', 'door',
    [item("Mateo's medium salsa", 'm', ['fragile']), item('Cento pepperoncini', 'm', ['fragile']), item('Chili sauce jar', 's', ['fragile']), item('Pickles or olives jar', 's', ['fragile'])]),
  row('Left door: bottom rack', 'door', 'Beer bottles · Hot sauces', 'Bottles stand upright at the bottom, where the weight is safest.', 'door',
    [item('Beer bottles', 'm', ['fragile']), item('Hot sauce bottles', 's', ['fragile'])]),
  row('Right door: middle rack', 'door', 'Creamer · Squeeze bottles · Drink mixes', 'Daily coffee and squeeze items stay in easy reach.', 'door',
    [item('Starbucks creamer'), item('Squeeze condiment bottle', 's'), item('Drink mixes', 's')]),
  row('Right door: bottom rack', 'door', 'Jars · Salsa · Small bottles', 'Heavy jars sit low on the door.', 'door',
    [item('Pepperoncini jar', 'm', ['fragile']), item('Salsa jar', 'm', ['fragile']), item('Small bottles', 's')]),
].map((r, i) => ({ ...r, shelfIndex: i }));

const step = (task, time, why, rows, goal) => ({ task, time, why, rows, ...(goal ? { goal, cite: `You told us: “${goal}”` } : {}) });

export const PLAN_1216 = {
  spaceType: 'Fridge',
  summary: 'A French door fridge with a crowded middle shelf and leftovers scattered, so food gets forgotten.',
  categories: ['Leftovers', 'Fresh produce', 'Dairy & eggs', 'Condiments & sauces', 'Drinks', 'Bread'],
  problems: ['Takeout boxes sit on two different shelves', 'Drinks and leftovers share the middle shelf', 'Items pushed to the back go unseen', 'Door shelves packed with duplicate sauces'],
  opportunities: ['One eye-level leftovers spot', 'Clear bin for fast-spoiling items', 'Drinks gathered in one zone', 'Door racks sorted by use'],
  map,
  geometry: { unit: 'in', width: 36, height: 70, depth: 30, shelfCount: 9, shelfYFracs: map.map((_, i) => Number((0.1 * (i + 1)).toFixed(2))), estimated: true },
  layout: { type: 'fridge', sections: [
    { id: 'shelves', label: 'Main shelves', place: 'back', rows: [0, 1, 2] },
    { id: 'drawers', label: 'Crisper drawers', place: 'lower', rows: [3] },
    { id: 'left-door', label: 'Left door', place: 'left', rows: [4, 5, 6] },
    { id: 'right-door', label: 'Right door', place: 'right', rows: [7, 8] },
  ] },
  safetyNotes: [
    'Keep raw meat or fish in a sealed tray on the lowest shelf, never near ready-to-eat food.',
    'Heavy drink packs and glass jars stay at or below eye level.',
  ],
  productNeeds: [],
  steps: [
    step('Take everything out and wipe the shelves', '20 min', 'A clean empty fridge shows what you really have.', [0, 1, 2]),
    step('Toss expired items and old leftovers', '15 min', 'Clears space and ends the hidden expired food.', [0, 1], 'Expired food hides in back'),
    step('Put all takeout boxes in the existing clear bin', '10 min', 'One bin means one place to check for leftovers.', [1], 'Leftovers get forgotten'),
    step('Move beer and sparkling water to the lower shelf', '10 min', 'Frees the middle shelf and keeps heavy packs low.', [2]),
    step('Split the crispers with the existing drawer organizers', '10 min', 'Each produce type gets its own spot.', [3]),
    step('Sort door sauces by type, one rack each', '15 min', 'Duplicate jars show up and you stop rebuying.', [4, 5, 6, 7, 8]),
  ],
  time: '1.5-2 hours',
  cost: '$0',
  seenSetup: 'frenchdoor',
};

/* The quick photo read of the same three photos, as scan-space returned it. */
export const SCAN_1216 = {
  seenSetup: 'frenchdoor', shelfCount: 5, size: { w_in: 36, h_in: 40, d_in: 28 },
  containers: [{ type: 'door-rack', count: 6 }, { type: 'clear-bin', count: 1 }, { type: 'drawer-organizer', count: 2 }, { type: 'tray', count: 1 }],
  categories: ['Leftovers', 'Fresh produce', 'Dairy & eggs', 'Condiments & sauces', 'Drinks'],
  items: [
    { name: "Mateo's medium salsa", shelf: null, count: 1, flags: ['fragile'] },
    { name: 'Beer bottles', shelf: null, count: 2, flags: ['fragile'] },
    { name: 'Hot sauce bottles', shelf: null, count: 3, flags: ['fragile'], uncertain: true },
    { name: 'Cento pepperoncini (jar)', shelf: null, count: 1, flags: ['fragile'] },
    { name: 'Pickles or olives (jar)', shelf: null, count: 1, flags: ['fragile'], uncertain: true },
    { name: 'Chili sauce (jar)', shelf: null, count: 1, flags: ['fragile'], uncertain: true },
    { name: 'Starbucks coffee creamer', shelf: null, count: 1, flags: [] },
    { name: 'Squeeze condiment bottle', shelf: null, count: 1, flags: [], uncertain: true },
    { name: 'Butter', shelf: null, count: 1, flags: [], uncertain: true },
    { name: 'Cream cheese', shelf: null, count: 1, flags: [], uncertain: true },
    { name: 'Eggs', shelf: 2, count: null, flags: [] },
    { name: 'Modelo Especial (cans)', shelf: 1, count: 4, flags: [] },
    { name: 'Greek yogurt', shelf: 0, count: 1, flags: [] },
    { name: 'Shredded cheese', shelf: 0, count: 1, flags: [], uncertain: true },
    { name: 'Takeout containers', shelf: 1, count: 3, flags: [] },
    { name: 'Bread', shelf: 1, count: 1, flags: [] },
    { name: 'Potatoes', shelf: 3, count: null, flags: [] },
    { name: 'Carrots', shelf: 3, count: 1, flags: [], uncertain: true },
    { name: 'Sparkling water (La Croix box)', shelf: 2, count: 1, flags: [] },
    { name: 'Mustard or mayo jar', shelf: 0, count: 1, flags: [], uncertain: true },
    { name: 'Orange jam or juice jar', shelf: 0, count: 1, flags: [], uncertain: true },
    { name: 'Vanilla ice cream or dessert box', shelf: 0, count: 1, flags: [], uncertain: true },
  ],
};

/* The re-run of 2026-12-17, after PR 296, with the same three photos and the
   freezer chips, raw meat and "Leftovers get forgotten" ticked. Recovered from
   the browser the same way (item sizes and flags restored by hand; names,
   zones, rows, sections and spotted list are the model's own). What it still
   got wrong: the wine rack the model saw went to "spotted" as a thing to tap,
   one row per door though the doors hold six bins, the clear bin listed as an
   item, and the eggs put in the crisper drawers. */
const map1217 = [
  row('Top shelf: dairy', 'arrowUp', 'Greek yogurt · Shredded cheese · Spreads', 'Dairy is grabbed often and stays easy to see up top.', 'shelf',
    [item('Greek yogurt'), item('Shredded cheese', 's'), item('Peanut butter or spread jar', 's', ['fragile'])]),
  row('Middle shelf: leftovers', 'eye', 'Leftovers · Takeout containers · Clear bin · Mustard or honey jar', 'Eye level means leftovers get seen and eaten first.', 'shelf',
    [item('Takeout containers (leftovers)'), item('Clear bin for leftovers'), item('Mustard or honey jar', 's', ['fragile'])], { eye: true }),
  row('Lower shelf: drinks', 'alignCenter', 'Beer · Modelo cans · Sparkling water', 'Heavy drink packs sit low.', 'shelf',
    [item('Modelo Especial cans', 'm', ['heavy']), item('Sparkling water case', 'l', ['heavy']), item('Beer bottles', 'm', ['fragile']), item('Canned drink', 's')]),
  row('Bottom shelf: raw meat', 'arrowDown', 'Raw meat & fish · Sealed tray', 'The lowest shelf keeps drips away from ready-to-eat food.', 'shelf',
    [item('Raw meat & fish (sealed tray)')]),
  row('Crisper drawers', 'archive', 'Potatoes · Carrots · Fresh produce · Eggs', 'Crispers hold humidity, so produce lasts longer.', 'drawer',
    [item('Potatoes'), item('Carrots'), item('Eggs'), item('Fresh produce', 's')]),
  row('Left door: sauces', 'door', 'Salsa · Hot sauce · Pickled peppers · Chili sauce', 'Sauces and jars are grouped by use.', 'door',
    [item("Mateo's medium salsa", 'm', ['fragile']), item('Hot sauce bottles', 's', ['fragile']), item('Pickled pepper jar', 'm', ['fragile']), item('Chili sauce jar', 's', ['fragile'])]),
  row('Right door: dairy extras', 'door', 'Butter · Creamer · Squeeze sauces · Pickles', 'Small daily items stay in easy reach.', 'door',
    [item('Butter', 's'), item('Coffee creamer'), item('Squeeze sauce bottles', 's'), item('Pickles or olives jar', 's', ['fragile'])]),
  row('Freezer drawer', 'archive', 'Frozen meals · Frozen vegetables & fruit · Ice cream', 'Frozen food stays together in the freezer drawer.', 'drawer',
    [item('Ice cream'), item('Frozen meals'), item('Frozen vegetables & fruit')]),
].map((r, i) => ({ ...r, shelfIndex: i }));

export const PLAN_1217 = {
  spaceType: 'Fridge',
  summary: 'A French door fridge with leftovers hidden in the back and crowded shelves and door bins.',
  categories: ['Leftovers', 'Fresh produce', 'Dairy & eggs', 'Condiments & sauces', 'Drinks', 'Frozen meals', 'Frozen vegetables & fruit', 'Raw meat & fish'],
  problems: ['Leftovers hide in the back', 'Shelves and door bins are crowded'],
  opportunities: ['One eye-level leftovers spot', 'Drinks gathered low'],
  map: map1217,
  geometry: { unit: 'in', width: 36, height: 69, depth: 24, shelfCount: 8, shelfYFracs: map1217.map((_, i) => Number((0.1 * (i + 1)).toFixed(2))), estimated: true },
  layout: { type: 'fridge', sections: [
    { id: 'shelves', label: 'Fridge shelves', place: 'back', rows: [0, 1, 2, 3] },
    { id: 'drawers', label: 'Crisper drawers', place: 'lower', rows: [4] },
    { id: 'doors', label: 'Doors', place: 'left', rows: [5, 6] },
    { id: 'freezer', label: 'Freezer', place: 'lower', rows: [7] },
  ] },
  safetyNotes: [
    'Raw meat and fish stay sealed on the lowest shelf, away from ready-to-eat food.',
    'Heavy drink packs sit low so nothing has to be lifted down from above.',
  ],
  productNeeds: [],
  spotted: [{ name: 'Takeout sauce cups', row: 3 }, { name: 'Wine rack', row: 3 }],
  steps: [
    step('Empty shelves and toss expired items', '20 min', 'A clean fridge shows what you have.', [0, 1, 2, 3]),
    step('Put leftovers in the existing clear bin', '10 min', 'One bin is one place to check.', [1], 'Leftovers get forgotten'),
    step('Move potatoes and carrots into crisper drawers', '10 min', 'Crispers hold humidity.', [4]),
    step('Sort sauces and jars between the two doors', '15 min', 'Jars show up and you stop rebuying.', [5, 6]),
    step('Move ice cream and frozen food to freezer', '5 min', 'Frozen food stays frozen.', [7]),
  ],
  time: '60-90 min',
  cost: '$0',
  seenSetup: 'frenchdoor',
};

/* The quick photo read of the re-run, as the browser kept it. It no longer
   lists door bins or crispers as owned organizers (PR 296), which also took
   away the only place the read said how many door bins the fridge has. */
export const SCAN_1217 = {
  seenSetup: 'frenchdoor', shelfCount: 6, size: { w_in: 36, h_in: 69, d_in: 24 },
  containers: [{ type: 'clear-bin', count: 1 }],
  categories: ['Leftovers', 'Fresh produce', 'Dairy & eggs', 'Condiments & sauces', 'Drinks'],
  items: [
    ["Mateo's medium salsa", 1, 1], ['Butter', 0, 1], ['Cream cheese or spread (tub)', 0, 1], ['Hot sauce bottles', 2, 3], ['Beer bottles', 2, 2],
    ['Canned drink', 2, 1], ['Pickled pepper jar (Cento)', 2, 1], ['Pickles or olives (jar)', 2, 1], ['Coffee creamer', 1, 2], ['Squeeze sauce bottles', 1, 2],
    ['Chili sauce jar', 2, 1], ['Modelo Especial cans', 3, 4], ['Bread', 3, 1], ['Takeout containers (leftovers)', 3, 2], ['Eggs', 4, 1],
    ['Sparkling water (La Croix case)', 4, 1], ['Potatoes', 5, 3], ['Carrots', 5, 1], ['Greek yogurt', 0, 1], ['Shredded cheese', 0, 1],
    ['Mustard or honey jar', 0, 1], ['Peanut butter or spread (jar)', 0, 1], ['Ice cream (Vanilla)', 0, 1],
  ].map(([name, shelf, count]) => ({ name, shelf, count, flags: [] })),
};

/* Re-run 2 on the live site (2026-12-18, after PR 297): 11 rows, door bins on
   both doors, the bottle rack planned. Rebuilt from the browser's plan state;
   the three things it still got wrong are kept as the model sent them:
   "Beer bottles" on both the bottle rack (row 2) and the left door's bottom
   bin (row 7), "Vanilla ice cream or frozen box" in spotted on row 0 (the top
   shelf), and the invented group "Bread spreads" on the right door. */
const map1218 = [
  row('Top shelf', 'arrowUp', 'Dairy · Yogurt · Cheese', 'Dairy stays together where it is easy to see.', 'shelf',
    [item('Greek yogurt'), item('Shredded cheese'), item('Dairy', 's')]),
  row('Middle shelf: leftovers', 'eye', 'Leftovers · Bread · Eggs', 'Eye level is where leftovers get noticed and eaten.', 'shelf',
    [item('Takeout containers'), item('Bread'), item('Eggs'), item('Mayonnaise or mustard jar', 's', ['fragile'])], { eye: true }),
  row('Bottle rack under middle shelf', 'alignCenter', 'Drinks · Beer · Sparkling water', 'Cans and bottles lie on the built-in rack.', 'shelf',
    [item('Modelo cans', 'm', ['heavy']), item('Sparkling water', 'm', ['heavy']), item('Beer bottles', 'm', ['fragile'])]),
  row('Crisper drawers', 'archive', 'Potatoes · Carrots · Produce', 'Crispers hold humidity, so produce lasts longer.', 'drawer',
    [item('Potatoes'), item('Carrots')]),
  row('Bottom drawer: raw meat', 'archive', 'Raw meat & fish', 'Raw meat sits lowest, sealed, away from ready-to-eat food.', 'drawer',
    [item('Raw meat & fish')]),
  row('Left door: top bin', 'door', 'Butter · Cream cheese', 'Small dairy fits the top bin.', 'door',
    [item('Butter', 's'), item('Cream cheese', 's')]),
  row('Left door: middle bin', 'door', 'Salsa · Hot sauce', 'Sauces stay together.', 'door',
    [item("Mateo's medium salsa", 'm', ['fragile']), item('Hot sauce bottles', 's', ['fragile'])]),
  row('Left door: bottom bin', 'door', 'Canned drink · Beer bottles', 'Bottles stand upright low on the door.', 'door',
    [item('Canned drink'), item('Beer bottles', 'm', ['fragile'])]),
  row('Right door: top bin', 'door', 'Dressing · Spreads', 'Daily jars in easy reach.', 'door',
    [item('Salad dressing or sauce jar', 's', ['fragile']), item('Bread spreads', 's')]),
  row('Right door: middle bin', 'door', 'Ketchup · Pickled peppers · Olives', 'Jars grouped by use.', 'door',
    [item('Ketchup', 's'), item('Pickled pepperoncini', 's', ['fragile']), item('Olives', 's', ['fragile'])]),
  row('Freezer drawer', 'archive', 'Frozen meals · Frozen vegetables & fruit', 'Frozen food stays together.', 'drawer',
    [item('Frozen meals'), item('Frozen vegetables & fruit')]),
].map((r, i) => ({ ...r, shelfIndex: i }));

export const PLAN_1218 = {
  ...PLAN_1217,
  map: map1218,
  geometry: { unit: 'in', width: 36, height: 70, depth: 24, shelfCount: 11, shelfYFracs: map1218.map((_, i) => Number((0.08 * (i + 1)).toFixed(2))), estimated: true },
  layout: { type: 'fridge', sections: [
    { id: 'shelves', label: 'Fridge shelves', place: 'back', rows: [0, 1, 2] },
    { id: 'drawers', label: 'Drawers', place: 'lower', rows: [3, 4] },
    { id: 'left-door', label: 'Left door', place: 'left', rows: [5, 6, 7] },
    { id: 'right-door', label: 'Right door', place: 'right', rows: [8, 9] },
    { id: 'freezer', label: 'Freezer', place: 'lower', rows: [10] },
  ] },
  spotted: [{ name: 'Takeout sauce cups', row: 1 }, { name: 'Vanilla ice cream or frozen box', row: 0 }],
  steps: [
    step('Empty shelves and toss expired items', '20 min', 'A clean fridge shows what you have.', [0, 1, 2]),
    step('Put leftovers front and center on the middle shelf', '10 min', 'One place to check.', [1], 'Leftovers get forgotten'),
    step('Lay beer and cans on the bottle rack', '5 min', 'The rack frees shelf space.', [2]),
    step('Sort jars and sauces into the door bins', '15 min', 'Jars show up and you stop rebuying.', [5, 6, 7, 8, 9]),
  ],
};

export const SCAN_1218 = {
  ...SCAN_1217,
  containers: [], doorBins: 6, bottleRack: { shelf: 1 }, size: { w_in: 36, h_in: 70, d_in: 24 }, shelfCount: 3,
};

/* The third re-run (2026-12-24), after #300. Ten rows. The photo read called
   a vanilla protein-shake case (it prints "VANILLA", "ELITE", "42g") an ice
   cream box, so a step sent the shakes to the freezer; no row covers the
   right door's bottom bin, the fullest one in the photos (beer bottles, hot
   sauce, ketchup); eggs are planned and offered again; a zone names a tray
   as if it were food. The read gave door things no place, so `door` is
   filled in here from the photos, as the read now does. */
const map1224 = [
  row('Top shelf', 'arrowUp', 'Cereal boxes · Peanut butter · Jam', 'Rarely checked items sit up here, out of the way.', 'shelf',
    [item('Cereal/snack boxes'), item('Peanut butter', 's'), item('Jam', 's', ['fragile'])]),
  row('Upper-middle shelf: leftovers', 'eye', 'Takeout containers · Sauce cups · Leftover tray', 'Eye level means leftovers are seen first and eaten first.', 'shelf',
    [item('Takeout containers (leftovers)'), item('Small sauce cups', 's')], { eye: true }),
  row('Lower-middle shelf: dairy and drinks', 'alignCenter', 'Eggs · Greek yogurt · Shredded cheese · La Croix · Modelo cans · Bread', 'Everyday dairy and drinks stay easy to grab.', 'shelf',
    [item('Eggs'), item('Greek yogurt', 's'), item('Shredded cheese', 's'), item('La Croix sparkling water'), item('Modelo beer (cans)'), item('Bread')]),
  row('Bottle rack', 'alignCenter', 'Beer bottles', 'The built-in rack holds tall bottles flat and steady.', 'shelf',
    [item('Beer bottles', 'm', ['fragile'])]),
  row('Crisper drawer', 'archive', 'Potatoes · Carrots · Fresh produce', 'Crispers hold humidity, so produce lasts longer.', 'drawer',
    [item('Potatoes'), item('Carrots'), item('Fresh produce', 's')]),
  row('Bottom drawer: raw meat', 'arrowDown', 'Raw meat & fish in a sealed tray', 'Lowest spot keeps raw juices away from ready food.', 'drawer',
    [item('Raw meat & fish')]),
  row('Left door: top bin', 'door', 'Butter · Banana pepper rings', 'Small items fit the shallow top bin.', 'door',
    [item('Butter', 's'), item('Banana pepper rings', 's', ['fragile'])]),
  row('Left door: middle and bottom bins', 'door', 'Coffee creamer · Hot sauce · Ketchup · Pickles/olives', 'Sauces together so nothing gets bought twice.', 'door',
    [item('Coffee creamer'), item('Hot sauce', 's'), item('Ketchup'), item('Pickles/olives jar', 's', ['fragile'])]),
  row('Right door: top and middle bins', 'door', "Mateo's salsa · Pickled jar", 'Jars sit low in the door so they are easy to reach.', 'door',
    [item("Mateo's salsa", 'm', ['fragile']), item('Pickled jar', 's', ['fragile'])]),
  row('Freezer drawer', 'archive', 'Frozen meals · Frozen vegetables & fruit · Ice cream box', 'Frozen food belongs in the freezer, not on fresh shelves.', 'drawer',
    [item('Vanilla ice cream box'), item('Frozen meals', 's'), item('Frozen vegetables & fruit')]),
].map((r, i) => ({ ...r, shelfIndex: i }));

export const PLAN_1224 = {
  ...PLAN_1218,
  summary: 'A French door fridge where leftovers sit scattered on several shelves and get buried behind other food.',
  problems: ['Leftovers spread across three shelves', 'Takeout boxes hide what is inside', 'Sauce cups lost among other items'],
  opportunities: ['One clear leftovers zone at eye level', 'Group condiments by door bin', 'Use the existing tray as a leftovers tray'],
  map: map1224,
  geometry: { unit: 'in', width: 36, height: 69, depth: 24, shelfCount: 10, shelfYFracs: map1224.map((_, i) => Number((0.092 * (i + 1)).toFixed(3))), estimated: true },
  layout: { type: 'fridge', sections: [
    { id: 'shelves', label: 'Main shelves', place: 'upper', rows: [0, 1, 2, 3] },
    { id: 'drawers', label: 'Drawers', place: 'lower', rows: [4, 5, 9] },
    { id: 'doors', label: 'Doors', place: 'wall', rows: [6, 7, 8] },
  ] },
  safetyNotes: ['Keep raw meat sealed in its own tray at the bottom, away from leftovers.'],
  productNeeds: [],
  spotted: [{ name: 'Hard-boiled or loose eggs in tray', row: 2 }],
  steps: [
    step('Empty the fridge and toss expired food', '20 min', 'Starting clean shows what you really have.', [0, 1, 2]),
    step('Move all leftovers to the eye-level shelf', '10 min', 'Leftovers are seen first and eaten first.', [1], 'Leftovers get forgotten'),
    step('Put leftovers on the existing tray', '5 min', 'One tray slides out so nothing hides behind.', [1], 'Leftovers get forgotten'),
    step('Put sauce cups in an existing box', '5 min', 'Small cups stop getting lost.', [1]),
    step('Group eggs, yogurt, cheese and drinks together', '10 min', 'Daily items stay in one grab-and-go spot.', [2, 3]),
    step('Move potatoes and carrots to the crisper', '5 min', 'Humidity keeps produce fresh longer.', [4]),
    step('Sort condiments into door bins by type', '15 min', 'Merging doubles shows what you already own.', [6, 7, 8]),
    step('Move ice cream to the freezer', '5 min', 'Frozen food does not belong on a shelf.', [0, 9]),
  ],
};

export const SCAN_1224 = {
  ...SCAN_1217,
  containers: [{ type: 'tray', count: 1 }, { type: 'box', count: 2 }],
  doorBins: 6, bottleRack: { shelf: 1 }, size: { w_in: 36, h_in: 70, d_in: 24 }, shelfCount: 4,
  items: [
    { name: 'Modelo beer (cans)', shelf: 1, count: 4, flags: [] },
    { name: 'Bread', shelf: 1, count: 1, flags: [], uncertain: true },
    { name: 'Takeout containers (leftovers)', shelf: 1, count: 2, flags: [] },
    { name: 'Takeout containers (leftovers)', shelf: 2, count: 1, flags: [] },
    { name: 'Small sauce cups', shelf: 2, count: 3, flags: [] },
    { name: 'Eggs', shelf: 2, count: 8, flags: [], uncertain: true },
    { name: 'La Croix sparkling water (box)', shelf: 2, count: 1, flags: [] },
    { name: 'Potatoes', shelf: 3, count: 3, flags: [] },
    { name: 'Carrots', shelf: 3, count: 1, flags: [], uncertain: true },
    { name: 'Vanilla ice cream/dessert box (Elite)', shelf: 0, count: 1, flags: [], uncertain: true },
    { name: 'Cereal/snack boxes', shelf: 0, count: 2, flags: [], uncertain: true },
    { name: 'Greek yogurt', shelf: 0, count: 1, flags: [] },
    { name: "Mateo's salsa", shelf: null, count: 1, flags: ['fragile'], door: 'right middle' },
    { name: 'Coffee creamer', shelf: null, count: 2, flags: [], door: 'left middle' },
    { name: 'Hot sauce', shelf: null, count: 3, flags: [], door: 'right bottom' },
    { name: 'Banana pepper rings (Cento)', shelf: null, count: 1, flags: ['fragile'], door: 'left bottom' },
    { name: 'Ketchup', shelf: null, count: 1, flags: [], uncertain: true, door: 'right bottom' },
    { name: 'Beer bottles', shelf: null, count: 3, flags: ['fragile'], door: 'right bottom' },
    { name: 'Butter', shelf: null, count: 1, flags: [], uncertain: true, door: 'right top' },
    { name: 'Pickles/olives jar', shelf: null, count: 1, flags: ['fragile'], uncertain: true, door: 'left bottom' },
  ],
};

/* Re-run 4 (12-23, 11:40 PM ET, live, after #317). What the server sent, so
   the repairs of #317 had already run on it. Still wrong: raw meat in the
   crisper row with the potatoes, the bottle rack merged into the shelf that
   holds the eggs (the read had it one shelf up), a title naming a jar the
   plan does not have, two left bins in one row, and a door step that leaves
   out the last bin. */
const mapRerun4 = [
  row('Top shelf', 'arrowUp', 'Dairy · Protein shakes · Bread spread jar', 'Everyday dairy stays easy to grab and see.', 'shelf',
    [item('Greek yogurt'), item('Shredded cheese'), item('Protein shakes')]),
  row('Middle shelf: leftovers', 'eye', 'Takeout containers · Mustard or mayo jar', 'Eye level makes leftovers the first thing you see.', 'shelf',
    [item('Takeout leftovers containers'), item('Bread'), item('Mustard or mayo jar', 's', ['fragile'])], { eye: true }),
  row('Lower shelf and bottle rack', 'alignCenter', 'Beer cans · Sparkling water · Eggs', 'Drinks and eggs sit together, out of the leftovers zone.', 'shelf',
    [item('Modelo Especial cans'), item('LaCroix sparkling water'), item('Eggs')]),
  row('Crisper drawers', 'archive', 'Potatoes · Raw meat in a sealed tray', 'Meat stays low and sealed, away from ready-to-eat food.', 'drawer',
    [item('Potatoes'), item('Raw meat')]),
  row('Left door: top and middle bins', 'door', 'Coffee creamer · Hot sauce', 'Small daily items fit well in door bins.', 'door',
    [item('Starbucks coffee creamer'), item('Hot sauce', 's', ['fragile'])]),
  row('Left door: bottom bin', 'door', 'Pepperoncini · Pickled jars', 'Jarred pickles stay together in the low bin.', 'door',
    [item('Pepperoncini', 's', ['fragile']), item('Pickled jalapeños', 's', ['fragile'])]),
  row('Right door: top bin', 'door', 'Butter', 'Butter is used often and fits the top bin.', 'door',
    [item('Butter', 's')]),
  row('Right door: middle bin', 'door', "Mateo's salsa", 'Salsa gets its own spot in the middle bin.', 'door',
    [item("Mateo's medium salsa", 'm', ['fragile'])]),
  row('Right door: bottom bin', 'door', 'Beer bottles · Ketchup', 'Heavy glass sits low in the bottom bin.', 'door',
    [item('Beer bottles', 'm', ['fragile']), item('Ketchup', 's')]),
  row('Freezer drawer', 'archive', 'Frozen meals · Frozen vegetables & fruit', 'Frozen food lives in the freezer, not on shelves.', 'drawer',
    [item('Frozen meals'), item('Frozen vegetables & fruit')]),
].map((r, i) => ({ ...r, shelfIndex: i }));

export const PLAN_RERUN4 = {
  ...PLAN_1218,
  summary: 'A French door fridge where leftovers hide mid-shelf behind other food.',
  problems: ['Leftovers hidden mid-shelf and behind boxes', 'Takeout containers spread across two shelves', 'Raw meat sits beside potatoes', 'Doors crowded with duplicate sauces'],
  map: mapRerun4,
  geometry: { unit: 'in', width: 36, height: 70, depth: 28, shelfCount: 10, shelfYFracs: mapRerun4.map((_, i) => Number((0.092 * (i + 1)).toFixed(3))), estimated: true },
  layout: { type: 'fridge', sections: [
    { id: 'shelves', label: 'Main shelves', place: 'upper', rows: [0, 1, 2] },
    { id: 'drawers', label: 'Drawers', place: 'lower', rows: [3, 9] },
    { id: 'leftdoor', label: 'Left door', place: 'left', rows: [4, 5] },
    { id: 'rightdoor', label: 'Right door', place: 'right', rows: [6, 7, 8] },
  ] },
  existing: [
    { icon: 'archive', title: 'Existing tray', detail: 'Use it as the leftovers tray on the middle shelf.' },
    { icon: 'archive', title: 'Takeout containers', detail: 'Stack them in the tray and keep lids facing out.' },
  ],
  safetyNotes: ['Keep raw meat sealed on the lowest level, away from ready-to-eat food.', 'Glass jars and bottles stay in lower door bins.'],
  productNeeds: [],
  spotted: [],
  steps: [
    step('Empty the middle shelf for leftovers', '10 min', 'A clear shelf gives leftovers one home.', [1], 'Leftovers get forgotten'),
    step('Put all takeout containers on the existing tray', '10 min', 'One tray slides out so nothing hides.', [1, 2], 'Leftovers get forgotten'),
    step('Toss old leftovers and wipe the shelves', '15 min', 'Starting clean shows what is still good.', [1, 2]),
    step('Move raw meat to a sealed tray in a drawer', '10 min', 'Keeps meat away from ready-to-eat food.', [3]),
    step('Group yogurt, cheese and shakes on the top shelf', '10 min', 'Daily things stay in one spot.', [0]),
    step('Put beer and sparkling water on the bottle rack', '10 min', 'Drinks stay together and off the leftovers shelf.', [2]),
    step('Sort door bins: sauces left, butter and salsa right', '15 min', 'Each bin gets one kind of item.', [4, 5, 6, 7]),
    step('Move frozen items to the freezer drawer', '5 min', 'Frozen food stays frozen.', [9]),
  ],
};

export const SCAN_RERUN4 = {
  ...SCAN_1224,
  containers: [{ type: 'tray', count: 1 }],
  items: [
    { name: 'Modelo Especial (cans)', shelf: 1, count: 4, flags: [] },
    { name: 'Takeout leftovers containers', shelf: 2, count: 2, flags: [] },
    { name: 'Eggs', shelf: 2, count: null, flags: [] },
    { name: 'LaCroix sparkling water', shelf: 2, count: null, flags: [] },
    { name: 'Potatoes', shelf: 3, count: 3, flags: [] },
    { name: 'Greek yogurt', shelf: 0, count: 1, flags: [] },
    { name: 'Bread', shelf: 1, count: 1, flags: [], uncertain: true },
    { name: 'Shredded cheese', shelf: 0, count: 1, flags: [], uncertain: true },
    { name: 'Protein shakes', shelf: 0, count: null, flags: [], uncertain: true },
    { name: 'Mustard or mayo jar', shelf: 0, count: 1, flags: ['fragile'], uncertain: true },
    { name: 'Starbucks coffee creamer', shelf: null, count: 1, flags: [], door: 'left middle' },
    { name: 'Hot sauce', shelf: null, count: 2, flags: ['fragile'], door: 'left middle' },
    { name: 'Pepperoncini (Cento)', shelf: null, count: 1, flags: ['fragile'], door: 'left bottom' },
    { name: 'Pickled jalapeños or salsa jar', shelf: null, count: 1, flags: ['fragile'], uncertain: true, door: 'left bottom' },
    { name: "Mateo's medium salsa", shelf: null, count: 1, flags: ['fragile'], door: 'right middle' },
    { name: 'Butter', shelf: null, count: 1, flags: [], uncertain: true, door: 'right top' },
    { name: 'Beer bottles', shelf: null, count: 2, flags: ['fragile'], door: 'right bottom' },
    { name: 'Ketchup', shelf: null, count: 1, flags: [], door: 'right bottom' },
  ],
};
