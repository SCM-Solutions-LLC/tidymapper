import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { state } = await import('../js/state.js');
const { normalizeAi } = await import('../js/plan.js');
const { getDemoScenario } = await import('../js/demo-scenarios.js');
const { AREAS, SPACE_CFG } = await import('../js/wizard-data.js');
const { rruleFor, whenText, icsText, googleUrl, eventNotes, suggestedEvery } = await import('../js/reminder.js');
const { RHYTHMS, DAYS, reminderParts, reminderNotes, firstWall, firstSend, nextSend, parseSchedule } = await import('../supabase/functions/_shared/reminder.js');
const { MAX_REMINDERS_PER_DAY, buildReminderEmail, postToResend, sendDueReminders } = await import('../supabase/functions/_shared/reminderEmail.js');
const EVERY = RHYTHMS.map((r) => r.id);

const NO_KIDS = { kids: { present: 'no', ages: [] }, pets: { present: null, types: [] }, mobility: [], notes: '' };
function plan(space) {
  state.space = space;
  state.dims = null;
  state.ai = normalizeAi(getDemoScenario(space, 'find', NO_KIDS));
}
const NOW = new Date(2026, 11, 24, 12, 30); // a Thursday
const WALL = new Date(Date.UTC(2026, 11, 24, 12, 30));
const pick = (every, day, time = '10:00') => ({ every, day, time });
const unfold = (ics) => ics.replace(/\r\n /g, '');

test('the first reminder is in the future and on the chosen day, for every choice', () => {
  for (const every of EVERY) for (let day = 0; day < 7; day++) for (const time of ['00:00', '12:30', '23:59']) {
    const d = firstWall(pick(every, day, time), WALL);
    assert.ok(d > WALL, `${every} ${DAYS[day]} ${time}`);
    assert.equal(d.getUTCDay(), day);
    // BYDAY=1XX: a start outside the first week would be an extra event.
    if (/month|quarter/.test(every)) assert.ok(d.getUTCDate() <= 7);
  }
  assert.equal(firstWall(pick(EVERY[0], 4, '13:00'), WALL).getUTCDate(), 24, 'later today counts');
  assert.equal(firstWall(pick(EVERY[0], 4, '12:30'), WALL).getUTCDate(), 31, 'right now does not');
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
  assert.equal(q.get('details'), eventNotes());
});

test('the notes carry zones but never the household', () => {
  plan('pantry');
  state.ai.map[0].why = 'WHYLEAK';
  state.ai.map[0].safety = { why: 'SAFETYLEAK' };
  const notes = eventNotes();
  assert.ok(notes.includes(state.ai.map[0].zone));
  assert.doesNotMatch(notes, /LEAK/);
});

test('shelves the plan left as flexible space do not crowd out the rest', () => {
  const row = (n, zone) => ({ lv: `Shelf ${n}`, zone });
  const map = [row(1, 'Flexible space'), row(2, 'Flexible space'),
    ...[3, 4, 5, 6, 7, 8, 9, 10].map((n) => row(n, `Zone ${n}`))];
  assert.deepEqual(reminderParts('pantry', map).zones.map((z) => z.zone),
    [3, 4, 5, 6, 7, 8, 9, 10].map((n) => `Zone ${n}`));
  assert.doesNotMatch(reminderNotes('pantry', [row(1, 'Flexible space')]), /Where things go/);
});

test('every space has its own checks, and a plan that says weekly gets weekly', () => {
  const seen = new Set();
  for (const { id } of Object.values(AREAS).flat()) {
    plan(id);
    state.ai.steps = [];
    assert.ok(EVERY.includes(suggestedEvery()));
    seen.add(eventNotes().split('\n').slice(3, 5).join());
  }
  assert.equal(seen.size, Object.values(AREAS).flat().length, 'a space fell back to the pantry');
  plan('linen');
  state.ai.steps = [];
  assert.equal(suggestedEvery(), 'quarterly');
  state.ai.steps = [{ t: 'Set a five-minute weekly reset and put it in the calendar' }];
  assert.equal(suggestedEvery(), 'weekly');
});

test('every goal the planner offers changes the steps, without saying the same thing twice', () => {
  for (const [space, { goals }] of Object.entries(SPACE_CFG)) {
    const usual = reminderParts(space, null).steps;
    const seen = new Set();
    for (const goal of goals) {
      const { steps } = reminderParts(space, null, [goal]);
      assert.ok(!usual.includes(steps[1]), `${space}: ${goal}`);
      assert.ok(steps.length <= 4 && new Set(steps).size === steps.length, `${space}: ${goal}`);
      assert.doesNotMatch(steps.join(), /kid|child|—/i);
      seen.add(steps[1]);
    }
    assert.equal(seen.size, goals.length, `${space}: two goals share a step`);
  }
  const usual = reminderParts('fridge', null).steps;
  for (const odd of [null, 'Leftovers get forgotten', [], [7], ['toString'], ['my own <b>words</b>'], ['Lids everywhere, no matches']]) {
    assert.deepEqual(reminderParts('fridge', null, odd).steps, usual);
  }
});

test('the calendar event follows the first goal picked', () => {
  plan('fridge');
  state.goals = ['The freezer is a mystery pile', 'Leftovers get forgotten'];
  assert.match(eventNotes(), /2\. Pick one forgotten thing in the freezer/);
  state.goals = [];
  assert.doesNotMatch(eventNotes(), /freezer to eat/);
});

/* ---------- email ---------- */

test('with several goals, each email takes the next one', () => {
  const goals = SPACE_CFG.fridge.goals.slice(0, 3);
  for (const every of EVERY) {
    const s = { ...row(1), every };
    let at = firstSend({ ...s, time: '10:00', tz: 'America/New_York' }, new Date('2027-01-01T12:00:00Z'));
    const second = [];
    for (let i = 0; i < 6; i++) {
      const { text, html } = buildReminderEmail({ ...s, next_at: at.toISOString() }, { name: 'Fridge', space_type: 'fridge', plan: null, goals }, 'https://f.example');
      const step = text.match(/^2\. (.*)$/m)[1];
      assert.ok(html.includes(step));
      second.push(step);
      at = nextSend({ ...s, tz: 'America/New_York' }, at, at);
    }
    assert.equal(new Set(second.slice(0, 3)).size, 3, every);
    assert.deepEqual(second.slice(3), second.slice(0, 3), every);
  }
});


test('an emailed schedule keeps its clock time through both clock changes', () => {
  const tz = 'America/New_York';
  const s = { every: 'weekly', day: 0, time: '10:00', tz };
  let at = firstSend(s, new Date('2027-03-01T12:00:00Z'));
  assert.equal(at.toISOString(), '2027-03-07T15:00:00.000Z');
  at = nextSend(s, at, at);
  assert.equal(at.toISOString(), '2027-03-14T14:00:00.000Z', 'spring forward');
  assert.equal(nextSend(s, new Date('2027-10-31T14:00:00Z'), at).toISOString(), '2027-11-07T15:00:00.000Z', 'fall back');
  // 02:30 does not exist on 14 March; the week after must still be 02:30.
  const gap = { ...s, time: '02:30' };
  const odd = nextSend(gap, new Date('2027-03-07T07:30:00Z'), new Date('2027-03-07T07:30:00Z'));
  assert.equal(nextSend(gap, odd, odd).toISOString(), '2027-03-21T06:30:00.000Z');
});

test('the next send keeps its beat and skips what is already past', () => {
  const s = { every: 'biweekly', day: 0, time: '10:00', tz: 'UTC' };
  assert.equal(nextSend(s, new Date('2027-01-03T10:00:00Z'), new Date('2027-01-20T00:00:00Z')).toISOString(), '2027-01-31T10:00:00.000Z');
  const q = { ...s, every: 'quarterly' };
  assert.equal(nextSend(q, new Date('2026-11-01T10:00:00Z'), new Date('2026-11-01T10:01:00Z')).toISOString(), '2027-02-07T10:00:00.000Z');
});

test('a schedule from a request is checked whole', () => {
  const ok = { every: 'weekly', day: 6, time: '09:15', tz: 'Asia/Kolkata' };
  assert.deepEqual(parseSchedule({ ...ok, next_at: 'x' }), ok);
  for (const bad of [{ every: 'hourly' }, { day: 7 }, { day: '6' }, { time: '9:15' }, { time: '24:00' }, { tz: 'Mars/Base' }, { tz: '' }]) {
    assert.equal(parseSchedule({ ...ok, ...bad }), null, JSON.stringify(bad));
  }
  assert.equal(parseSchedule(null), null);
});

const row = (n, next_at = '2027-01-03T10:00:00.000Z') => ({
  space_id: `s${n}`, user_id: `u${n}`, token: `t${n}`, every: 'weekly', day: 0, time: '10:00', tz: 'UTC', next_at, last_sent_at: null,
});
const AT = new Date('2027-01-03T10:05:00Z');
function world(rows, over = {}) {
  const sent = [];
  return {
    sent, rows,
    deps: {
      now: AT, functionUrl: 'https://f.example/space-reminder',
      sentSince: async (iso) => rows.filter((r) => r.last_sent_at && r.last_sent_at >= iso).length,
      due: async (iso, n) => rows.filter((r) => r.next_at <= iso).slice(0, n).map((r) => ({ ...r })),
      move: async (r, to, from) => {
        const live = rows.find((x) => x.space_id === r.space_id && x.next_at === from);
        if (live) Object.assign(live, to);
        return !!live;
      },
      load: async (r) => ({ email: `${r.user_id}@example.com`, space: { name: 'Pantry', space_type: 'pantry', plan: { map: [] } } }),
      send: async (email, key) => { sent.push([email.to[0], key]); },
      ...over,
    },
  };
}

test('a due reminder goes out once, even when two runs overlap', async () => {
  const w = world([row(1), row(2, '2027-01-10T10:00:00.000Z')]);
  const both = await Promise.all([sendDueReminders(w.deps), sendDueReminders(w.deps)]);
  assert.equal(both[0].sent + both[1].sent, 1);
  assert.deepEqual(w.sent, [['u1@example.com', 'reminder/s1/1798970400000']]);
  assert.equal(w.rows[0].next_at, '2027-01-10T10:00:00.000Z');
});

test('a failed send is put back and does not stop the others', async () => {
  const w = world([row(1), row(2)]);
  const send = w.deps.send;
  w.deps.send = async (email, key) => { if (key.includes('s1/')) throw new Error('resend_500'); return send(email, key); };
  assert.deepEqual(await sendDueReminders(w.deps), { sent: 1, failed: 1, skipped: 0 });
  assert.deepEqual([w.rows[0].next_at, w.rows[0].last_sent_at], ['2027-01-03T10:00:00.000Z', null]);
  w.deps.send = send;
  await sendDueReminders(w.deps);
  assert.equal(w.sent.length, 2, 'the retry reuses the same key');
  assert.equal(w.sent[1][1], 'reminder/s1/1798970400000');
});

test('reminders stop short of the quota sign-in codes need, and a day-late one is skipped', async () => {
  const old = Array.from({ length: MAX_REMINDERS_PER_DAY - 1 }, (_, i) => ({ ...row(i + 10, '2027-01-10T10:00:00.000Z'), last_sent_at: '2027-01-03T09:00:00.000Z' }));
  const w = world([row(1), row(2), ...old]);
  assert.equal((await sendDueReminders(w.deps)).sent, 1);
  assert.equal((await sendDueReminders(w.deps)).capped, true);
  assert.equal(w.sent.length, 1);

  const late = world([row(1, '2026-12-27T10:00:00.000Z')]);
  assert.deepEqual(await sendDueReminders(late.deps), { sent: 0, failed: 0, skipped: 1 });
  assert.equal(late.rows[0].next_at, '2027-01-10T10:00:00.000Z');
  assert.equal(late.rows[0].last_sent_at, null);
});

test('the email escapes names, can be stopped, and never names the household', async () => {
  const mail = buildReminderEmail(row(1), {
    name: 'Mom\n<b>& Dad</b>', space_type: 'pantry',
    plan: { map: [{ lv: 'Top shelf', zone: 'Snacks <img>', why: 'WHYLEAK', safety: { why: 'SAFELEAK' } }] },
  }, 'https://f.example/space-reminder');
  assert.equal(mail.subject, 'Tidy reminder: Mom <b>& Dad</b>');
  assert.doesNotMatch(mail.html, /<b>|<img>/);
  assert.match(mail.html, /Mom &lt;b&gt;&amp; Dad&lt;\/b&gt;[\s\S]*Top shelf[\s\S]*Snacks &lt;img&gt;/);
  assert.doesNotMatch(mail.html + mail.text, /LEAK|\u2014/);
  assert.equal(mail.headers['List-Unsubscribe'], '<https://f.example/space-reminder?off=t1>');
  assert.equal(mail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.ok(mail.text.includes('https://tidymapper.com/?reminder-off=t1'));

  const calls = [];
  const fetchFn = async (url, o) => { calls.push(o); return { ok: calls.length === 1, status: 422 }; };
  await postToResend(mail, { apiKey: 'k', idempotencyKey: 'i', fetchFn });
  assert.equal(calls[0].headers['idempotency-key'], 'i');
  await assert.rejects(() => postToResend(mail, { apiKey: 'k', idempotencyKey: 'i', fetchFn }), /resend_422/);
});

test('each kind of space opens with its own animation, and none of them loops', () => {
  const kinds = Object.values(AREAS).flat().map((a) => a.id);
  const pictures = (space_type) => {
    const { html } = buildReminderEmail(row(1), { name: 'Space', space_type, plan: null }, 'https://f.example');
    return [...html.matchAll(/https:\/\/tidymapper\.com\/(assets\/[^")]+)/g)].map((m) => m[1]);
  };
  for (const kind of kinds) {
    const gif = `assets/email/tidy-${kind}.gif`;
    assert.ok(pictures(kind).includes(gif), kind);
    for (const f of pictures(kind)) assert.ok(readFileSync(new URL(`../${f}`, import.meta.url)).length < 300_000, f);
    // A looping GIF carries this block. Mail apps have no pause button.
    assert.ok(!readFileSync(new URL(`../${gif}`, import.meta.url)).includes('NETSCAPE2.0'), kind);
  }
  // An old plan with no type still gets a picture that exists.
  for (const odd of [null, 'attic', 'toString']) assert.ok(pictures(odd).includes('assets/email/tidy-pantry.gif'));
});
