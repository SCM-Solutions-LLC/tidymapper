// The tidy-up reminder: what it says and when it falls. Shared by the
// calendar event (js/reminder.js), the reminder email (send-reminders) and
// the Node tests, so the three can never disagree.
//
// Wall time: a "wall" here is a Date whose UTC fields hold the clock on the
// reader's wall. Date arithmetic on it never meets a clock change; only
// utcOf() turns it into an instant, in a named zone.

export const RHYTHMS = [
  { id: 'weekly', label: 'Every week' },
  { id: 'biweekly', label: 'Every 2 weeks' },
  { id: 'monthly', label: 'Every month' },
  { id: 'quarterly', label: 'Every 3 months' },
];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MINUTES = 5;

/* How often a space drifts, and the two things that go wrong in it first. A
   weekly nudge for a linen closet is one people learn to dismiss, so the
   default follows the space. */
const UPKEEP = {
  pantry: ['biweekly', 'Pull older food to the front', 'Note anything running low'],
  cabinet: ['monthly', 'Match lids to their containers', 'Move anything unused off the easy shelves'],
  drawers: ['monthly', 'Empty out crumbs and strays', 'Check that every drawer still closes easily'],
  fridge: ['weekly', 'Move leftovers to the front, and toss what is past its date', 'Wipe up any spills'],
  closet: ['monthly', 'Rehang or refold what slipped', 'Set aside one thing you no longer wear'],
  dresser: ['monthly', 'Refold the top layer', 'Set aside one thing you no longer wear'],
  bathroom: ['monthly', 'Toss empties and anything past its date', 'Check under the sink for leaks'],
  linen: ['quarterly', 'Straighten the stacks', 'Set aside worn sheets and towels'],
  garage: ['quarterly', 'Clear the floor back to its zones', 'Bring this season’s gear to the front'],
  workbench: ['monthly', 'Clear the work surface', 'Return tools to their spots'],
};
// A plan saved before spaces had types, or with one since dropped, reads as a pantry.
export const spaceKind = (space) => (Object.hasOwn(UPKEEP, space || '') ? space : 'pantry');
const upkeep = (space) => UPKEEP[spaceKind(space)];

/* One quick step for each answer to "What bugs you most?", in the planner's
   own words (SPACE_CFG goals, js/wizard-data.js; a test keeps the two in
   step). The plan's fix is a one-time job, like adding dividers. These are
   what keeps it fixed. A number says which of the space's two checks the step
   takes the place of, where the two would say the same thing twice.

   Calendars and inboxes are shared, so a step never says who lives there. */
const FIND = "Can't find anything";
const ROOM = 'Always running out of room';
const KIDS = "Kids can't reach their things";
const CLUTTER = 'Looks cluttered';
const TIDY = 'Hard to keep tidy';
const REACH = 'Put the grab-it-yourself things back within easy reach';
const DRIFT = 'Find the spot that got messy first, and give one thing there a better home';
const UNUSED = 'Set aside one thing you have not used in a year';
const OFTEN = 'Put what you use most back at the front';
/** @type {Record<string, Record<string, string | [string, number]>>} */
const GOAL_STEPS = {
  pantry: {
    [FIND]: 'Turn packages so you can read them from the front',
    [ROOM]: 'Set aside one thing nobody is eating',
    [KIDS]: REACH,
    'Expired food hides in back': ['Check the back row for anything past its date, and pull older food to the front', 0],
    'No system for restocking': ['Check what is running low, and add it to your shopping list', 1],
    [CLUTTER]: 'Line up the front row on each shelf',
    [TIDY]: DRIFT,
  },
  cabinet: {
    [FIND]: OFTEN,
    [ROOM]: [UNUSED, 1],
    'Counters are always full': 'Clear the counter, starting with what has a home in here',
    'Lids everywhere, no matches': ['Match every lid to its container, and let go of the extras', 0],
    [KIDS]: REACH,
    [CLUTTER]: 'Clear anything parked on top of a stack',
    [TIDY]: DRIFT,
  },
  drawers: {
    [FIND]: OFTEN,
    [ROOM]: UNUSED,
    'It became the junk drawer': 'Give three odds and ends a real home, or let them go',
    'Things jam when it opens': ['Take out whatever stops a drawer from closing easily', 1],
    [CLUTTER]: 'Line things up so nothing overlaps',
    [TIDY]: DRIFT,
  },
  fridge: {
    [FIND]: 'Turn jars and tubs so you can read them from the front',
    'Leftovers get forgotten': ['Put leftovers at eye level, plan to eat the oldest next, and toss what is past its date', 0],
    'Produce goes bad before we eat it': 'Check the produce, and put the ripest where you will see it',
    'Expired food hides in back': ['Check the back of every shelf, and toss what is past its date', 0],
    'The freezer is a mystery pile': 'Pick one forgotten thing in the freezer to eat next',
    [ROOM]: 'Finish or toss one nearly empty jar',
    [TIDY]: DRIFT,
  },
  closet: {
    [FIND]: 'Group like with like again: shirts with shirts, pants with pants',
    [ROOM]: ['Set aside three things you no longer wear', 1],
    'Outfits take forever': 'Put one outfit together, and hang it as a set',
    'Clothes pile up on a chair': 'Clear the chair: hang it, fold it or wash it',
    [KIDS]: REACH,
    [CLUTTER]: 'Face the hangers one way, and straighten the stacks',
    [TIDY]: DRIFT,
  },
  dresser: {
    [FIND]: 'Stand folded clothes on edge so you can see each one',
    'Drawers jam or overflow': 'Take out whatever stops a drawer from closing easily',
    'Folding never lasts': ['Refold one drawer so everything stands on edge', 0],
    [ROOM]: ['Set aside three things you no longer wear', 1],
    [CLUTTER]: 'Clear the top of the dresser',
    [TIDY]: DRIFT,
  },
  bathroom: {
    [FIND]: 'Turn bottles so you can read them from the front',
    'Products keep multiplying': 'Group the duplicates, and put the open one in front',
    'Under-sink is a jumble': 'Stand everything under the sink back up, clear of the pipe',
    'Counter is always full': 'Clear the counter down to what you use every day',
    'Expired stuff hides in back': ['Reach to the back, and toss empties and anything past its date', 0],
    [TIDY]: DRIFT,
  },
  linen: {
    [FIND]: 'Put each size of sheet back in its own stack',
    [ROOM]: ['Set aside worn or spare sheets and towels', 1],
    'Sheet sets get separated': 'Tuck each sheet set back inside its own pillowcase',
    'Towels avalanche when you pull one': ['Split any stack that leans into two shorter ones', 0],
    [CLUTTER]: 'Turn the folded edges to face out',
    [TIDY]: DRIFT,
  },
  garage: {
    [FIND]: 'Check that each bin still holds one kind of thing',
    'The floor is a pile zone': ['Clear one floor pile, and give each thing in it a place off the floor', 0],
    'No room for the car': ['Clear the floor where the car goes', 0],
    'Seasonal stuff gets buried': ['Move last season’s gear to the back, and this season’s to the front', 1],
    [ROOM]: UNUSED,
    [TIDY]: DRIFT,
  },
  workbench: {
    "Can't find the right tool": ['Return tools to their spots, with the ones you use most in plain sight', 1],
    'The bench is buried': ['Clear the bench down to its bare top', 0],
    'Small parts everywhere': 'Sort one handful of loose parts back where they belong',
    'Cords tangle': 'Coil and tie any loose cords',
    [ROOM]: UNUSED,
    [TIDY]: DRIFT,
  },
};

/* Someone who picked several gets the next one each time, so the emails do not
   all read alike. A calendar event is written once and keeps the first. Only
   the planner's own answers count: nothing a person typed can reach a step. */
function checksFor(space, goals, turn) {
  const [, ...checks] = upkeep(space);
  const table = GOAL_STEPS[spaceKind(space)];
  const theirs = (Array.isArray(goals) ? goals : []).filter((g) => typeof g === 'string' && Object.hasOwn(table, g));
  if (!theirs.length) return checks;
  const [step, instead] = [table[theirs[turn % theirs.length]]].flat();
  return [step, ...checks.filter((_, i) => i !== instead)];
}

export function defaultRhythm(space, steps) {
  // A plan that tells its reader to do a weekly reset must not open a dialog
  // that suggests another rhythm.
  if ((steps || []).some((s) => /weekly reset/i.test(String((s && (s.t ?? s.task)) || '')))) return 'weekly';
  return upkeep(space)[0];
}

export const reminderTitle = (name) => `${String(name || 'My space').replace(/\s+/g, ' ').trim()}: ${MINUTES}-minute tidy`;

/* Zones only. A row's reason and safety note can quote the household ("your
   3-year-old"), and calendars and inboxes are shared with people the plan
   was not. A shelf the plan left as "Flexible space" says nothing about where
   things go, and it would use up one of the eight lines. */
export function reminderParts(space, map, goals = [], turn = 0) {
  return {
    intro: `Set a timer for ${MINUTES} minutes and stop when it rings.`,
    steps: ['Put strays back where they belong', ...checksFor(space, goals, turn)],
    zones: (Array.isArray(map) ? map : []).filter((r) => r && r.zone && r.zone !== 'Flexible space').slice(0, 8)
      .map((r) => ({ level: String(r.lv ?? r.level), zone: String(r.zone) })),
  };
}

export function reminderNotes(space, map, goals = [], turn = 0) {
  const { intro, steps, zones } = reminderParts(space, map, goals, turn);
  return [
    intro,
    '',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    ...(zones.length ? ['', 'Where things go:', ...zones.map((z) => `- ${z.level}: ${z.zone}`)] : []),
  ].join('\n');
}

/* ---------- when ---------- */

const months = { monthly: 1, quarterly: 3 };
const clock = (time) => time.split(':').map(Number);

// "Monthly on Saturday" is the first Saturday of the month.
function firstDayOfMonth({ day, time }, year, month) {
  const [h, m] = clock(time);
  const d = new Date(Date.UTC(year, month, 1, h, m));
  d.setUTCDate(1 + ((day - d.getUTCDay() + 7) % 7));
  return d;
}

/* The first date the schedule lands on, strictly after `now`. A calendar
   shows the start date whether or not the rule covers it, so the two must
   agree or the reader gets one extra event on a day they did not pick. */
export function firstWall(choice, now) {
  if (!months[choice.every]) {
    const [h, m] = clock(choice.time);
    const ahead = (choice.day - now.getUTCDay() + 7) % 7;
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + ahead, h, m));
    if (d <= now) d.setUTCDate(d.getUTCDate() + 7);
    return d;
  }
  const at = (n) => firstDayOfMonth(choice, now.getUTCFullYear(), now.getUTCMonth() + n);
  const d = at(0);
  return d > now ? d : at(1);
}

function stepWall(choice, prev) {
  if (months[choice.every]) return firstDayOfMonth(choice, prev.getUTCFullYear(), prev.getUTCMonth() + months[choice.every]);
  const [h, m] = clock(choice.time);
  return new Date(Date.UTC(prev.getUTCFullYear(), prev.getUTCMonth(), prev.getUTCDate() + (choice.every === 'biweekly' ? 14 : 7), h, m));
}

export function wallAt(instant, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(instant).map((x) => [x.type, Number(x.value)]));
  return new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second));
}

export function utcOf(wall, tz) {
  // The offset is read at a guess, then again at the corrected instant, which
  // settles it on either side of a clock change.
  let t = wall.getTime();
  for (let i = 0; i < 2; i++) t = wall.getTime() - (wallAt(new Date(t), tz).getTime() - Math.floor(t / 1000) * 1000);
  return new Date(t);
}

export const firstSend = (s, now) => utcOf(firstWall(s, wallAt(now, s.tz)), s.tz);

// The next one after `prev`, on the same beat, skipping any already past.
export function nextSend(s, prev, now) {
  let wall = wallAt(prev, s.tz);
  let at;
  do { wall = stepWall(s, wall); at = utcOf(wall, s.tz); } while (at <= now);
  return at;
}

// Counts a schedule's sends, so each is one more than the last. Where it starts means nothing.
export function turnOf({ every }, instant) {
  const at = new Date(instant);
  if (months[every]) return Math.floor((at.getUTCFullYear() * 12 + at.getUTCMonth()) / months[every]);
  return Math.floor(at.getTime() / ((every === 'biweekly' ? 14 : 7) * 86400000));
}

/** A schedule from a request body, or null. */
export function parseSchedule(body) {
  const { every, day, time, tz } = body || {};
  if (!RHYTHMS.some((r) => r.id === every)) return null;
  if (!Number.isInteger(day) || day < 0 || day > 6) return null;
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  if (typeof tz !== 'string' || !tz || tz.length > 64) return null;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { return null; }
  return { every, day, time, tz };
}

export function rhythmText({ every, day }) {
  return {
    weekly: `every ${DAYS[day]}`,
    biweekly: `every other ${DAYS[day]}`,
    monthly: `the first ${DAYS[day]} of each month`,
    quarterly: `the first ${DAYS[day]} of every third month`,
  }[every];
}
