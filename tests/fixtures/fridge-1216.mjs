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
