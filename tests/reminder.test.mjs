import test from 'node:test';
import assert from 'node:assert/strict';

const { state } = await import('../js/state.js');
const { normalizeAi } = await import('../js/plan.js');
const { getDemoScenario } = await import('../js/demo-scenarios.js');
const { AREAS } = await import('../js/wizard-data.js');
const { EVERY, DAYS, firstDate, rruleFor, whenText, icsText, googleUrl, reminderNotes, defaultEvery } = await import('../js/reminder.js');

const NO_KIDS = { kids: { present: 'no', ages: [] }, pets: { present: null, types: [] }, mobility: [], notes: '' };
function plan(space) {
  state.space = space;
  state.dims = null;
  state.ai = normalizeAi(getDemoScenario(space, 'find', NO_KIDS));
}
const NOW = new Date(2026, 11, 24, 12, 30); // a Thursday
const pick = (every, day, time = '10:00') => ({ every, day, time });
const unfold = (ics) => ics.replace(/\r\n /g, '');

test('the first reminder is in the future and on the chosen day, for every choice', () => {
  for (const every of EVERY) for (let day = 0; day < 7; day++) for (const time of ['00:00', '12:30', '23:59']) {
    const d = firstDate(pick(every, day, time), NOW);
    assert.ok(d > NOW, `${every} ${DAYS[day]} ${time}`);
    assert.equal(d.getDay(), day);
    // BYDAY=1XX: a start outside the first week would be an extra event.
    if (/month/.test(every)) assert.ok(d.getDate() <= 7);
  }
  assert.equal(firstDate(pick(EVERY[0], 4, '13:00'), NOW).getDate(), 24, 'later today counts');
  assert.equal(firstDate(pick(EVERY[0], 4, '12:30'), NOW).getDate(), 31, 'right now does not');
});

test('each rhythm writes its rule and says it in words', () => {
  assert.equal(rruleFor(pick(EVERY[0], 0)), 'FREQ=WEEKLY;BYDAY=SU');
  assert.equal(rruleFor(pick(EVERY[1], 6)), 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA');
  assert.equal(rruleFor(pick(EVERY[2], 1)), 'FREQ=MONTHLY;BYDAY=1MO');
  assert.equal(rruleFor(pick(EVERY[3], 1)), 'FREQ=MONTHLY;INTERVAL=3;BYDAY=1MO');
  assert.match(whenText(pick(EVERY[1], 0), NOW), /^First one: Sunday, December 27 at 10:00\sAM\. Then every other Sunday\.$/);
});

test('the calendar file is valid: CRLF, folded at 75 octets, escaped, one alarm', () => {
  plan('pantry');
  state.ai.map[0].zone = 'Snacks, bars; crème brûlée “treats” and other things the shelf keeps in easy reach';
  const ics = icsText(pick(EVERY[1], 0), NOW);
  assert.doesNotMatch(ics.replace(/\r\n/g, ''), /[\r\n]/);
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  const flat = unfold(ics);
  assert.match(flat, /\r\nDTSTART:20261227T100000\r\nDTEND:20261227T100500\r\nRRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SU\r\n/);
  assert.ok(flat.includes('Snacks\\, bars\\; crème brûlée “treats”'));
  assert.equal(flat.match(/BEGIN:VALARM/g).length, 1);
});

test('the Google link carries the same event', () => {
  plan('fridge');
  const q = new URL(googleUrl(pick(EVERY[0], 0), NOW)).searchParams;
  assert.equal(q.get('dates'), '20261227T100000/20261227T100500');
  assert.equal(q.get('recur'), 'RRULE:FREQ=WEEKLY;BYDAY=SU');
  assert.equal(q.get('details'), reminderNotes());
});

test('the notes carry zones but never the household', () => {
  plan('pantry');
  state.ai.map[0].why = 'WHYLEAK';
  state.ai.map[0].safety = { why: 'SAFETYLEAK' };
  const notes = reminderNotes();
  assert.ok(notes.includes(state.ai.map[0].zone));
  assert.doesNotMatch(notes, /LEAK/);
});

test('every space has its own checks, and a plan that says weekly gets weekly', () => {
  const seen = new Set();
  for (const { id } of Object.values(AREAS).flat()) {
    plan(id);
    state.ai.steps = [];
    assert.ok(EVERY.includes(defaultEvery()));
    seen.add(reminderNotes().split('\n').slice(3, 5).join());
  }
  assert.equal(seen.size, Object.values(AREAS).flat().length, 'a space fell back to the pantry');
  plan('linen');
  state.ai.steps = [];
  assert.equal(defaultEvery(), 'Every 3 months');
  state.ai.steps = [{ t: 'Set a five-minute weekly reset and put it in the calendar' }];
  assert.equal(defaultEvery(), 'Every week');
});
