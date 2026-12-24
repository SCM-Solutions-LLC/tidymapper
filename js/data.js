import { SVG } from './icons.js';

export const SPACES = [
  {id:'pantry',ico:SVG.pantry,ttl:'Pantry',rec:true},
  {id:'cabinet',ico:SVG.cabinet,ttl:'Kitchen cabinet'},
  {id:'drawers',ico:SVG.drawers,ttl:'Kitchen drawers'},
  {id:'junk',ico:SVG.junk,ttl:'Junk drawer'},
  {id:'closet',ico:SVG.closet,ttl:'Closet'},
  {id:'walkin',ico:SVG.walkin,ttl:'Walk-in closet'},
  {id:'linen',ico:SVG.linen,ttl:'Linen closet'},
  {id:'bathroom',ico:SVG.bath,ttl:'Bathroom vanity'},
  {id:'fridge',ico:SVG.fridge,ttl:'Fridge &amp; freezer'},
  {id:'garage',ico:SVG.garage,ttl:'Garage shelf'},
  {id:'attic',ico:SVG.attic,ttl:'Attic / storage area'},
  {id:'laundry',ico:SVG.laundry,ttl:'Laundry room'},
  {id:'kids',ico:SVG.kids,ttl:'Kids’ storage'},
  {id:'other',ico:SVG.other,ttl:'Other'}
];
/* Space picker groups: keeps 14 options scannable, especially on phones */
export const SPACE_GROUPS = [
  {id:'kitchen', label:'Kitchen',            spaces:['pantry','cabinet','drawers','junk','fridge']},
  {id:'bedroom', label:'Bedroom closets',    spaces:['closet','walkin']},
  {id:'bath',    label:'Bathroom & laundry', spaces:['bathroom','linen','laundry']},
  {id:'storage', label:'Storage & other',    spaces:['garage','attic','kids','other']}
];

export const GOALS = [
  ['find','Make items easier to find'],
  ['clutter','Reduce visual clutter'],
  ['own','Use only what I already own'],
  ['capacity','Maximize storage capacity'],
  ['kid','Make it kid-friendly'],
  ['minimal','Create a minimal look'],
  ['shop','Prepare for storage product recommendations'],
  ['unsure','I’m not sure. Suggest the best plan']
];
export const CAPTURE = [
  {id:'photos',ico:SVG.camera,ttl:'Upload photos',sub:'Best for most spaces. 3 to 5 photos'},
  {id:'video',ico:SVG.video,ttl:'Record or upload a short video',sub:'We extract key frames automatically'},
  {id:'demo',ico:SVG.sparkles,ttl:'Use demo example',sub:'See a finished plan with sample data'}
];
/* DETAIL_TOGGLES used to live here: seven yes/no questions whose answers were
   stored as state.detail_*, sent to the backend as `toggles`, and acted on by
   applyToggles() in personalize.js. No screen has rendered them for a long
   time, so the export had no importer and the questions could never be
   answered — a dead list that read as a live feature.
   The state plumbing stays: db.js rehydrates toggles from saved spaces, and
   applyToggles still honours them, so a space saved while the questions
   existed keeps its personalization. Re-introducing the questions is a product
   decision about wizard length, not a repair. */
export const PREFS = [
  'Use only what I already own','Open to buying storage','Keep frequent items easy to reach',
  'Hide visual clutter','Kid-friendly access','No drilling or permanent installation',
  'Minimal look','Labels and categories','Maximize vertical space',
  'Make heavy items safer','Use clear containers','Use baskets / hidden storage','Easy to maintain',
  /* Seven of the 27 style cards resolved to no preference at all — "Drawer
     dividers", "Matching hangers", "File-folded drawers", "Shelf dividers",
     "A slot for everything", "Shadow-board pegboard", "A drawer per tool
     type". The style step read as a taste question the plan never answered. */
  'Use dividers','Matching hangers','File-fold clothes','Outline tools on a pegboard','One category per drawer',
  /* "Everything on the wall" used to bridge to 'Maximize vertical space', whose
     handler adds risers — which sit ON shelves, the opposite of clearing the
     floor. The garage card promises hooks and racks, so it needs its own. */
  'Wall-mounted storage'
];
export const BUDGETS = ['$0','Under $50','Under $100','Under $250','No budget selected'];
export const EFFORT = [
  ['Quick 30-minute reset','A fast tidy of the worst spots'],
  ['1-hour cleanup','Reset and regroup the main shelves'],
  ['Weekend project','Empty, sort, and rebuild the system'],
  ['Full reorganization','Every item gets a dedicated home']
];

/* Demo / mock AI output */
export const DEMO_CATS = ['Snacks','Canned goods','Pasta & grains','Baking supplies','Spices & sauces','Breakfast items','Paper goods','Bulk overflow','Kids’ snacks','Loose packets','Duplicate items','Possible expired items'];

export const MAP = [
  {lv:'Top shelf',ic:'arrowUp',zone:'Backup paper goods · Party supplies · Rarely used items',why:'Light and rarely used, so they do not need to be easy to reach.',
    shelfIndex:0,safety:{flag:'keep-high',why:'Only light, rarely used things up here, out of the way of daily traffic.'},
    items:[{name:'Paper goods',size:'l',flags:[]},{name:'Party supplies',size:'l',flags:[]},{name:'Rarely used',size:'m',flags:[]}]},
  {lv:'Eye level',ic:'eye',eye:true,zone:'Daily snacks · Breakfast items · Coffee or tea',why:'Frequently used items should be visible and easy to access.',
    shelfIndex:1,safety:{flag:null,why:null},
    items:[{name:'Daily snacks',size:'m',flags:['kid-frequent']},{name:'Breakfast',size:'m',flags:[]},{name:'Coffee & tea',size:'s',flags:[]}]},
  {lv:'Middle shelf',ic:'alignCenter',zone:'Canned goods · Pasta · Grains · Dinner ingredients',why:'Meal-building items should be grouped together to reduce searching.',
    shelfIndex:2,safety:{flag:null,why:null},
    items:[{name:'Canned goods',size:'m',flags:['heavy']},{name:'Pasta & grains',size:'m',flags:[]},{name:'Dinner ingredients',size:'m',flags:[]}]},
  {lv:'Lower shelf',ic:'arrowDown',zone:'Bulk overflow · Kid-friendly snacks · Large containers',why:'Heavy items are safer lower down, and kid snacks stay within reach.',
    shelfIndex:3,safety:{flag:'kid-safe',why:'Kid snacks stay reachable without climbing; heavy items cannot fall far.'},
    items:[{name:'Bulk overflow',size:'l',flags:['heavy']},{name:'Kid snacks',size:'s',flags:['kid-frequent']},{name:'Large containers',size:'l',flags:[]}]},
  {lv:'Door / side',ic:'panelRight',zone:'Spices · Sauces · Small packets',why:'Small items are easier to manage in narrow zones or small organizers.',
    shelfIndex:4,safety:{flag:null,why:null},
    items:[{name:'Spices',size:'s',flags:[]},{name:'Sauces',size:'s',flags:['fragile']},{name:'Small packets',size:'s',flags:[]}]}
];
export const DEMO_GEOMETRY = {unit:'in',width:30,height:84,depth:14,shelfCount:5,shelfYFracs:[0.08,0.30,0.52,0.72,0.90],estimated:true};
export const DEMO_SAFETY_NOTES = [
  'Kid snacks live on the lower shelf so small hands can reach them without climbing.',
  'Heavy jars and cans stay at waist height or below, so nothing heavy can fall from above.'
];
export const DEMO_PRODUCT_NEEDS = [
  // Mirrors the pantry scenario in demo-scenarios.js: what fits its shelves.
  {type:'clear-bin',qty:2,purpose:'Corral loose snack packets so they stay visible',targetZone:'Eye level',maxDims:{w_in:10.5,h_in:8,d_in:14},priority:'high'},
  {type:'can-riser',qty:1,purpose:'See every can without digging',targetZone:'Middle shelf',maxDims:{w_in:18,h_in:14,d_in:14},priority:'high'},
  {type:'turntable',qty:1,purpose:'Reach sauces at the back of the deep shelf',targetZone:'Middle shelf',maxDims:{w_in:13,h_in:6,d_in:13},priority:'nice'},
  {type:'shelf-riser',qty:1,purpose:'Turn unused vertical space into a second level',targetZone:'Eye level',maxDims:{w_in:14,h_in:9,d_in:14},priority:'nice'},
  {type:'airtight-container',qty:2,purpose:'Keep flour and sugar fresh and stackable',targetZone:'Middle shelf',maxDims:{w_in:6.5,h_in:13,d_in:14},priority:'nice'},
  {type:'label-set',qty:1,purpose:'Make the zones easy for the whole household to keep',targetZone:'Every zone',maxDims:null,priority:'nice'}
];
export const EXISTING = [
  {ico:'shoppingBag',ft:'Reuse: 2 baskets',fd:'Use these for snacks and breakfast items.'},
  {ico:'archive',ft:'Reuse: deep bin',fd:'Use for overflow and backup items.'},
  {ico:'arrowsH',ft:'Right-side open space',fd:'Assign to daily-use items.'},
  {ico:'arrowsV',ft:'Unused vertical space',fd:'Stack cans by type to reclaim height.'},
  {ico:'arrowDownCircle',ft:'Lower shelf',fd:'Move heavy items here for stability.'},
  {ico:'minusCircle',ft:'Keep one zone empty',fd:'Leave room near the front for daily access.'}
];
export const STEPS = [
  {t:'Remove expired or duplicate items first',m:'10 min',w:'This creates space before reorganizing anything.'},
  {t:'Pull similar items into groups',m:'15 min',w:'Similar items need to live together so the system is easy to maintain.'},
  {t:'Separate daily-use items from rarely used items',m:'10 min',w:'Daily-use items should be easier to reach.'},
  {t:'Move light backups, like paper goods, to the top shelf',m:'10 min',w:'They are rarely needed, and nothing heavy sits overhead.'},
  {t:'Put heavy items on the lowest shelf',m:'5 min',w:'Bulk overflow goes here too. It is safer and more stable.'},
  {t:'Use existing baskets for snacks and breakfast items',m:'10 min',w:'Loose packets create clutter unless they have a clear home.'},
  {t:'Assign a clear zone to every category',m:'15 min',w:'The system only works if every item has a home.'},
  {t:'Add labels if available',m:'10 min',w:'Labels make the system easier to maintain.'},
  {t:'Take a final photo',m:'2 min',w:'This helps track progress and compare before / after.'}
];
/* Purchase suggestions now come from productNeeds (AI or demo) matched
   against the curated catalog in data/catalog.json — see js/catalog.js. */
export const AFTER_MODES = ['Use existing containers','Minimal look','More bins','More labels','Kid-friendly setup','Hidden storage'];
export const CUSTOMIZE = [
  ['minimal','Make it more minimal','Fewer visible items, more hidden storage, calmer shelves.'],
  /* There used to be three cards here and all three ran the same two lines:
     'Make it more budget-friendly', 'Use only what I already own' and
     'Remove storage product recommendations' each dropped productNeeds and
     turned the upsell off. Same defect the fewer/faster pair had below — two
     buttons, one behaviour, and only one of them describing it — except this
     time there were three. One card, saying what it does. */
  ['own','Use only what I already own','Removes the product recommendations and drops the plan to $0.'],
  ['kid','Make it more kid-friendly','Moves snacks lower and adds clear, reachable zones.'],
  ['capacity','Maximize storage capacity','Adds risers and stacking to reclaim vertical space.'],
  ['hide','Hide more clutter','Shifts loose items into bins and baskets.'],
  ['labels','Add more labels','Every zone gets a labeled home.'],
  ['fewer','Reduce the number of steps','Condenses the plan into a quick 5-step reset.'],
  /* It used to say "targets a 30-minute version" and produce a 50-minute plan,
     because it did exactly what "Reduce the number of steps" does — take the
     first five. Two buttons, one behaviour, and only one of them described it
     honestly. This one now keeps the five QUICKEST steps, which is a different
     answer to a different question, and the promise is what it actually does. */
  ['faster','Make it faster','Keeps the five quickest steps.'],
  ['addprod','Add storage product recommendations','Turns on the optional upgrade plan.']
];
/* Every entry here has to do something. "Schedule a session" used to sit in
   this list and answer "coming soon" — there is no booking flow behind it and
   no date for one, so it was advertising a service that does not exist. It
   comes back the day there is something to book. */
export const SAVE_OPTS = [
  [SVG.bookmark,'Save plan'],
  [SVG.download,'Download checklist'],
  [SVG.printer,'Print or save as PDF'],
  [SVG.send,'Send shopping list'],
  [SVG.calendar,'Set a tidy-up reminder'],
  [SVG.refreshCw,'Start another space'],
  [SVG.columns,'Compare before &amp; after'],
  [SVG.users,'Share with family / roommate']
];
// The site feedback form (js/screens/siteFeedback.js): what a note is about.
export const FB_TOPICS = ['Something is broken', 'Something is confusing', 'An idea', 'Something else'];
export const FB_USEFUL = ['Not useful','Somewhat useful','Very useful'];
export const FB_PAY = ['No','Maybe','Yes, I would pay for this'];
export const FB_VS = ['Yes, I want instructions','I mostly want the final image','I want both','I’m not sure'];
export const FB_NEXT = ['Pantry','Closet','Garage','Attic','Kitchen cabinets','Laundry room','Kids’ room','Bathroom storage','Other'];

/* The first rows describe work that only happens when the user actually gave
   us media. Shown unconditionally they were a lie: a plan built with no photos
   still ticked off "Reviewing uploaded photos or video" with a green check,
   and a photo run ticked off "Extracting key frames", which is what happens
   to a video. loading.js picks the list to match what was supplied. */
export const LOAD_LABELS_PHOTOS = [
  'Reviewing uploaded photos','Detecting visible item categories',
];
export const LOAD_LABELS_VIDEO = [
  'Reviewing uploaded video','Extracting key frames','Detecting visible item categories',
];
export const LOAD_LABELS_MEDIA = LOAD_LABELS_VIDEO;
export const LOAD_LABELS_COMMON = [
  'Understanding existing space features','Finding unused vertical and shelf space','Grouping similar items',
  'Creating organization zones','Building your move-by-move plan','Preparing optional upgrades'
];
export const LOAD_LABELS = [...LOAD_LABELS_MEDIA, ...LOAD_LABELS_COMMON];
/* Shown instead of the media rows when the plan is built from answers alone. */
export const LOAD_LABELS_NO_MEDIA = [
  'Reading the measurements you gave us','Matching your setup to a layout',
];

