/* Heavy things and glass stay at eye level or lower, in what someone adds or
   moves by hand too. The plan's own rows already follow the rule (the
   validator's lowerHeavyOverhead, planSchema.js); a thing typed in or picked
   from the wall view's list never went through it, so a cast iron pan could
   be put on a top shelf without a word.

   Pure: rows are the plan's map, top row first by shelfIndex, as the
   validator reads them. A row is above the eye when it comes before the eye
   row of its own wall. A wall with no eye row is left alone. */
import { overheadKind } from '../supabase/functions/_shared/hazards.js';

const RECEIVING = new Set(['shelf', 'floor', 'worktop']);
const wallOf = (r) => (r && r.wall != null ? r.wall : '');

function eyeRowFor(rows, row) {
  return (rows || []).find((r) => r && r.eye === true && wallOf(r) === wallOf(row)) || null;
}

/* 'heavy' or 'breakable' when the thing should not go above the eye, else
   null. Its flags when it has any (the plan's things), else its name. */
export function keepLowKind(item) {
  if (!item || !item.name) return null;
  return overheadKind({ name: item.name, flags: Array.isArray(item.flags) ? item.flags : [] });
}

export function aboveEye(rows, row) {
  if (!row || !Number.isInteger(row.shelfIndex)) return false;
  const eye = eyeRowFor(rows, row);
  return !!eye && row.shelfIndex < eye.shelfIndex;
}

/* Where a heavy or breakable thing aimed at `row` should go instead: the eye
   row of that wall, or the first row under it that takes things. null when
   the row is fine as it is. */
export function lowerRowFor(item, rows, row) {
  if (!keepLowKind(item) || !aboveEye(rows, row)) return null;
  const eye = eyeRowFor(rows, row);
  const takes = (r) => r.surface == null || RECEIVING.has(r.surface);
  if (takes(eye)) return eye;
  return (rows || [])
    .filter((r) => r && wallOf(r) === wallOf(row) && Number.isInteger(r.shelfIndex) && r.shelfIndex > eye.shelfIndex && takes(r))
    .sort((a, b) => a.shelfIndex - b.shelfIndex)[0] || null;
}

/* The word for the heads-up: what makes it unsafe up high. */
export function keepLowWord(item) {
  return keepLowKind(item) === 'breakable' ? 'Glass' : 'Heavy things';
}
