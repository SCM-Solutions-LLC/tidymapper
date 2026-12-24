/* Heavy things and glass stay at eye level or lower, in what someone adds or
   moves by hand too. The plan's own rows already follow the rule (the
   validator's lowerHeavyOverhead, planSchema.js); a thing typed in or picked
   from the wall view's list never went through it, so a cast iron pan could
   be put on a top shelf without a word.

   Pure: rows are the plan's map, top row first by shelfIndex, as the
   validator reads them. A row is above the eye when it comes before the eye
   row of its own wall. A wall the plan marked no eye row on (the short run of
   the built-in L-shaped plans) is read by height instead, as the validator
   does: its highest row at or under EYE_IN stands in for the eye row. That
   needs the plan's geometry; without it such a wall is left alone. */
import { overheadKind } from '../supabase/functions/_shared/hazards.js';

/* The validator's EYE_IN (planSchema.js, which the browser does not load). */
export const EYE_IN = 60;
const RECEIVING = new Set(['shelf', 'floor', 'worktop']);
const wallOf = (r) => (r && r.wall != null ? r.wall : '');
const onFloor = (r) => r.surface === 'floor' || r.wall === 'floor';
const indexOf = (rows, r) => (r && Number.isInteger(r.shelfIndex) ? r.shelfIndex : (rows || []).indexOf(r));

function wallRows(rows, row) {
  return (rows || []).filter((r) => r && wallOf(r) === wallOf(row))
    .sort((a, b) => indexOf(rows, a) - indexOf(rows, b));
}

/* A row's height in inches as the 3D view draws it, or null: the validator's
   rowHeights().drawn, kept in step by tests/keep-low.test.mjs. A plan with
   walls spreads each wall's rows over the same height; a single unit uses the
   plan's own shelf positions. */
export function drawnHeightIn(rows, row, geometry) {
  if (onFloor(row)) return 0;
  const H = Number(geometry && geometry.height) || 0;
  if (H <= 0) return null;
  if ((rows || []).some((r) => r && r.wall != null && r.wall !== 'floor')) {
    const run = wallRows(rows, row).filter((r) => !onFloor(r));
    const top = H * 0.9;
    const bottom = Math.min(6, top);
    if (run.length === 1) return Math.min(60, top);
    return bottom + (top - bottom) * (1 - run.indexOf(row) / (run.length - 1));
  }
  const frac = Number((geometry.shelfYFracs || [])[indexOf(rows, row)]);
  return frac >= 0 && frac <= 1 ? H * (1 - frac) : null;
}

function eyeRowFor(rows, row, geometry) {
  const run = wallRows(rows, row);
  return run.find((r) => r.eye === true)
    || run.find((r) => { const h = drawnHeightIn(rows, r, geometry); return h !== null && h <= EYE_IN; })
    || null;
}

/* Glass by what it holds. The plan's own things carry a "fragile" flag from
   the model; a thing someone adds is only a name, and "Wine bottles" or
   "Mason jars" never says the word glass. Only names that are always glass:
   a plain jar or bottle may well be plastic. */
const ALCOHOL = '(?:wine|champagne|prosecco|beer|liquor|spirits|whiske?y|vodka|gin|rum|tequila)';
const ALWAYS_GLASS = new RegExp(`\\b(?:${ALCOHOL} bottles?|bottles? of (?:\\w+ )?${ALCOHOL}|(?:mason|canning) jars?)\\b`, 'i');

/* 'heavy' or 'breakable' when the thing should not go above the eye, else
   null. Its flags when it has any (the plan's things), else its name. */
export function keepLowKind(item) {
  if (!item || !item.name) return null;
  return overheadKind({ name: item.name, flags: Array.isArray(item.flags) ? item.flags : [] })
    || (ALWAYS_GLASS.test(item.name) ? 'breakable' : null);
}

export function aboveEye(rows, row, geometry) {
  const at = indexOf(rows, row);
  if (!row || at < 0) return false;
  const eye = eyeRowFor(rows, row, geometry);
  return !!eye && at < indexOf(rows, eye);
}

/* Where a heavy or breakable thing aimed at `row` should go instead: the eye
   row of that wall, or the first row under it that takes things. null when
   the row is fine as it is. */
export function lowerRowFor(item, rows, row, geometry) {
  if (!keepLowKind(item) || !aboveEye(rows, row, geometry)) return null;
  const from = indexOf(rows, eyeRowFor(rows, row, geometry));
  return wallRows(rows, row)
    .find((r) => indexOf(rows, r) >= from && (r.surface == null || RECEIVING.has(r.surface))) || null;
}

/* The word for the heads-up: what makes it unsafe up high. */
export function keepLowWord(item) {
  return keepLowKind(item) === 'breakable' ? 'Glass' : 'Heavy things';
}
