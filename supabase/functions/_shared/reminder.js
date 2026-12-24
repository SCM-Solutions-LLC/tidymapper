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

export function defaultRhythm(space, steps) {
  // A plan that tells its reader to do a weekly reset must not open a dialog
  // that suggests another rhythm.
  if ((steps || []).some((s) => /weekly reset/i.test(String((s && (s.t ?? s.task)) || '')))) return 'weekly';
  return upkeep(space)[0];
}

export const reminderTitle = (name) => `${String(name || 'My space').replace(/\s+/g, ' ').trim()}: ${MINUTES}-minute tidy`;

/* Zones only. A row's reason and safety note can quote the household ("your
   3-year-old"), and calendars and inboxes are shared with people the plan
   was not. */
export function reminderParts(space, map) {
  const [, ...checks] = upkeep(space);
  return {
    intro: `Set a timer for ${MINUTES} minutes and stop when it rings.`,
    steps: ['Put strays back where they belong', ...checks],
    zones: (Array.isArray(map) ? map : []).filter((r) => r && r.zone).slice(0, 8)
      .map((r) => ({ level: String(r.lv ?? r.level), zone: String(r.zone) })),
  };
}

export function reminderNotes(space, map) {
  const { intro, steps, zones } = reminderParts(space, map);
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
