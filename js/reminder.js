import { state } from './state.js';
import { activeMapV2 } from './plan.js';
import { spaceName } from './planExport.js';

/* The tidy-up reminder: a repeating calendar event built from the plan.

   The reader's own calendar does the reminding, so there is nothing to sign
   up for, nothing stored here, and stopping it is deleting an event. Pure
   builders only; the dialog is screens/reminder.js. */

export const EVERY = ['Every week', 'Every 2 weeks', 'Every month', 'Every 3 months'];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
// The ?ref= tag the link home carries (js/telemetry.js), so a visit a
// reminder brought back can be counted.
export const PLAN_URL = 'https://tidymapper.com/?ref=tidy-reminder';
const MINUTES = 5;

/* How often a space drifts, and the two things that go wrong in it first. A
   weekly nudge for a linen closet is one people learn to dismiss, so the
   default follows the space. */
const UPKEEP = {
  pantry: ['Every 2 weeks', 'Pull older food to the front', 'Note anything running low'],
  cabinet: ['Every month', 'Match lids to their containers', 'Move anything unused off the easy shelves'],
  drawers: ['Every month', 'Empty out crumbs and strays', 'Check that every drawer still closes easily'],
  fridge: ['Every week', 'Move leftovers to the front, and toss what is past its date', 'Wipe up any spills'],
  closet: ['Every month', 'Rehang or refold what slipped', 'Set aside one thing you no longer wear'],
  dresser: ['Every month', 'Refold the top layer', 'Set aside one thing you no longer wear'],
  bathroom: ['Every month', 'Toss empties and anything past its date', 'Check under the sink for leaks'],
  linen: ['Every 3 months', 'Straighten the stacks', 'Set aside worn sheets and towels'],
  garage: ['Every 3 months', 'Clear the floor back to its zones', 'Bring this season’s gear to the front'],
  workbench: ['Every month', 'Clear the work surface', 'Return tools to their spots'],
};
const upkeep = () => UPKEEP[state.space] || UPKEEP.pantry;

export function defaultEvery() {
  // A plan that tells its reader to do a weekly reset must not open a dialog
  // that suggests another rhythm.
  const steps = (state.ai && state.ai.steps) || [];
  if (steps.some((s) => /weekly reset/i.test(String((s && (s.t ?? s.task)) || '')))) return EVERY[0];
  return upkeep()[0];
}

const isMonthly = (every) => every === EVERY[2] || every === EVERY[3];

/* The first date the rule lands on, strictly after `now`. A calendar shows
   the start date whether or not the rule covers it, so the two must agree or
   the reader gets one extra event on a day they did not pick. */
export function firstDate({ every, day, time }, now = new Date()) {
  const [h, m] = time.split(':').map(Number);
  if (!isMonthly(every)) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ((day - now.getDay() + 7) % 7), h, m);
    if (d <= now) d.setDate(d.getDate() + 7);
    return d;
  }
  // Monthly means the first Saturday (say) of the month.
  for (let ahead = 0; ; ahead++) {
    const d = new Date(now.getFullYear(), now.getMonth() + ahead, 1, h, m);
    d.setDate(1 + ((day - d.getDay() + 7) % 7));
    if (d > now) return d;
  }
}

export function rruleFor({ every, day }) {
  const code = DAY_CODES[day];
  if (every === EVERY[0]) return `FREQ=WEEKLY;BYDAY=${code}`;
  if (every === EVERY[1]) return `FREQ=WEEKLY;INTERVAL=2;BYDAY=${code}`;
  if (every === EVERY[2]) return `FREQ=MONTHLY;BYDAY=1${code}`;
  return `FREQ=MONTHLY;INTERVAL=3;BYDAY=1${code}`;
}

export function whenText(choice, now = new Date()) {
  const d = firstDate(choice, now);
  const date = d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day = DAYS[choice.day];
  const then = {
    [EVERY[0]]: `every ${day}`,
    [EVERY[1]]: `every other ${day}`,
    [EVERY[2]]: `the first ${day} of each month`,
    [EVERY[3]]: `the first ${day} of every third month`,
  }[choice.every];
  return `First one: ${date} at ${time}. Then ${then}.`;
}

export const reminderTitle = () => `${spaceName()}: ${MINUTES}-minute tidy`;

/* Zones only. A row's reason and safety note can quote the household ("your
   3-year-old"), and calendars are shared with people the plan was not. */
export function reminderNotes() {
  const [, ...checks] = upkeep();
  const zones = activeMapV2().slice(0, 8).map((r) => `- ${r.lv ?? r.level}: ${r.zone}`);
  return [
    `Set a timer for ${MINUTES} minutes and stop when it rings.`,
    '',
    '1. Put strays back where they belong',
    ...checks.map((c, i) => `${i + 2}. ${c}`),
    ...(zones.length ? ['', 'Where things go:', ...zones] : []),
    '',
    `TidyMapper: ${PLAN_URL}`,
  ].join('\n');
}

const p2 = (n) => String(n).padStart(2, '0');
// Local wall time with no zone: 10 AM stays 10 AM through a clock change.
const stamp = (d) => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}T${p2(d.getHours())}${p2(d.getMinutes())}00`;
const endOf = (d) => new Date(d.getTime() + MINUTES * 60000);

// RFC 5545: escape text, and fold lines at 75 octets without splitting a character.
const esc = (s) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
function fold(line) {
  const size = (s) => new TextEncoder().encode(s).length;
  const out = [];
  let cur = '';
  for (const ch of line) {
    if (size(cur + ch) > 75) { out.push(cur); cur = ' '; }
    cur += ch;
  }
  return [...out, cur].join('\r\n');
}

export function icsText(choice, now = new Date()) {
  const start = firstDate(choice, now);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TidyMapper//Tidy reminder//EN',
    'BEGIN:VEVENT',
    `UID:${crypto.randomUUID()}@tidymapper.com`,
    `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(endOf(start))}`,
    `RRULE:${rruleFor(choice)}`,
    `SUMMARY:${esc(reminderTitle())}`,
    `DESCRIPTION:${esc(reminderNotes())}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(reminderTitle())}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n');
}

export function googleUrl(choice, now = new Date()) {
  const start = firstDate(choice, now);
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: reminderTitle(),
    details: reminderNotes(),
    dates: `${stamp(start)}/${stamp(endOf(start))}`,
    recur: `RRULE:${rruleFor(choice)}`,
  });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (zone) q.set('ctz', zone);
  return `https://calendar.google.com/calendar/render?${q}`;
}
