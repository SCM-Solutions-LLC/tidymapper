// Telemetry event contract, shared by the client (js/telemetry.js imports it
// relatively), the track-events edge function, and the Node test suite.
//
// Privacy rules, enforced here rather than by convention:
// - Event names come from a fixed allowlist. Unknown names are dropped.
// - Props are flat primitives only (string/number/boolean), no nesting —
//   so photos, free text blobs, and structured personal data can't ride along.
// - String props are capped hard; a whole event serializes to <= 1 KB.
// - No IPs, no exact timestamps from the client (the server stamps arrival).

export const EVENT_NAMES = [
  'screen_viewed',        // { screen, ref } — wizard funnel / drop-off. ref
                          //   is the ?ref= tag of the shared link the visit
                          //   came in on, absent without one (js/telemetry.js)
  'plan_created',         // { space, source, steps, walls, spotted }: a plan
                          //   was generated. walls is how many map rows
                          //   resolved to a wall, spotted how many items the
                          //   plan set aside for the user to add; both are
                          //   numbers. Adding a prop needs no redeploy of
                          //   track-events: the server copy gates event
                          //   names, not props.
  'step_checked',         // { index, total, checkedCount } — the >=3 signal
  'product_clicked',      // { retailer, productType } — shopping intent
  'plan_rated',           // { useful, checkedCount, total, source } — the
                          //   usefulness signal at the moment of tapping,
                          //   before the rest of the form is filled in or
                          //   abandoned
  'feedback_submitted',   // { useful, pay, vs, nextSpace } — pay is the
                          //   willingness-to-pay answer, its own question now
                          //   rather than a fourth option on `useful`
  'share_link_created',   // {} — owner minted a read-only link
  'shared_plan_viewed',   // {} — someone opened a share link
  'after_render_requested', // { ok } — the before/after preview feature
  'space_saved',          // { auto, space } — a row reached the spaces table.
                          //   auto:true is the autosave that fires with the
                          //   plan; false is an explicit save or share.
  'setup_mismatch_choice', // { choice } — the photos showed a different
                          //   setup from the card picked, and the user chose
                          //   'switch' or 'keep'. Counts only: no setup names,
                          //   no photos.
  'reminder_created',     // { via, every, space }: a tidy-up reminder was
                          //   set. via is 'google', 'file' or 'email'. For
                          //   the first two, whether the event was then
                          //   saved happens in the calendar app, unseen.
];

const MAX_STRING = 80;
const MAX_EVENT_BYTES = 1024;
const MAX_BATCH = 25;

// Returns the sanitized event, or null if it should be dropped entirely.
export function sanitizeEvent(ev) {
  if (!ev || typeof ev !== 'object') return null;
  if (!EVENT_NAMES.includes(ev.name)) return null;
  const props = {};
  if (ev.props && typeof ev.props === 'object' && !Array.isArray(ev.props)) {
    for (const [k, v] of Object.entries(ev.props)) {
      if (!/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/.test(k)) continue;
      if (typeof v === 'number' && Number.isFinite(v)) props[k] = v;
      else if (typeof v === 'boolean') props[k] = v;
      else if (typeof v === 'string') props[k] = v.slice(0, MAX_STRING);
      // objects, arrays, null, undefined: dropped — flat primitives only
    }
  }
  const out = { name: ev.name, props };
  if (JSON.stringify(out).length > MAX_EVENT_BYTES) return null;
  return out;
}

// Validate a client batch: cap the count, sanitize each event, drop the rest.
export function sanitizeBatch(events) {
  if (!Array.isArray(events)) return [];
  return events.slice(0, MAX_BATCH).map(sanitizeEvent).filter(Boolean);
}
