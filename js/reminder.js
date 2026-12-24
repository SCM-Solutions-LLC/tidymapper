import { state } from './state.js';
import { activeMapV2 } from './plan.js';
import { spaceName } from './planExport.js';
import { MINUTES, defaultRhythm, firstWall, reminderNotes, reminderTitle, rhythmText } from '../supabase/functions/_shared/reminder.js';

/* The tidy-up reminder as a repeating calendar event.

   The reader's own calendar does the reminding, so there is nothing to sign
   up for, nothing stored here, and stopping it is deleting an event. What it
   says and when it falls is shared with the reminder email
   (_shared/reminder.js); this is only the two calendar formats. */

// The ?ref= tag the link home carries (js/telemetry.js), so a visit a
// reminder brought back can be counted.
export const PLAN_URL = 'https://tidymapper.com/?ref=tidy-reminder';

export const suggestedEvery = () => defaultRhythm(state.space, state.ai && state.ai.steps);

const wallNow = (now) => new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()));
const starts = (choice, now) => firstWall(choice, wallNow(now));

export function whenText(choice, now = new Date()) {
  const d = starts(choice, now);
  const date = d.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
  return `First one: ${date} at ${time}. Then ${rhythmText(choice)}.`;
}

const title = () => reminderTitle(spaceName());
export const eventNotes = () => `${reminderNotes(state.space, activeMapV2(), state.goals)}\n\nTidyMapper: ${PLAN_URL}`;

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
export function rruleFor({ every, day }) {
  const code = DAY_CODES[day];
  return {
    weekly: `FREQ=WEEKLY;BYDAY=${code}`,
    biweekly: `FREQ=WEEKLY;INTERVAL=2;BYDAY=${code}`,
    monthly: `FREQ=MONTHLY;BYDAY=1${code}`,
    quarterly: `FREQ=MONTHLY;INTERVAL=3;BYDAY=1${code}`,
  }[every];
}

const compact = (d) => d.toISOString().replace(/[-:]|\.\d+/g, '');
// Wall time with no zone: 10 AM stays 10 AM through a clock change.
const stamp = (wall) => compact(wall).slice(0, -1);
const endOf = (wall) => new Date(wall.getTime() + MINUTES * 60000);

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
  const start = starts(choice, now);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TidyMapper//Tidy reminder//EN',
    'BEGIN:VEVENT',
    `UID:${crypto.randomUUID()}@tidymapper.com`,
    `DTSTAMP:${compact(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(endOf(start))}`,
    `RRULE:${rruleFor(choice)}`,
    `SUMMARY:${esc(title())}`,
    `DESCRIPTION:${esc(eventNotes())}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(title())}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n');
}

export function googleUrl(choice, now = new Date()) {
  const start = starts(choice, now);
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: title(),
    details: eventNotes(),
    dates: `${stamp(start)}/${stamp(endOf(start))}`,
    recur: `RRULE:${rruleFor(choice)}`,
  });
  const zone = localZone();
  if (zone) q.set('ctz', zone);
  return `https://calendar.google.com/calendar/render?${q}`;
}

export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
