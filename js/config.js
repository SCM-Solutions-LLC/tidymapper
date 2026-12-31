/* Backend wiring. Filled in when the Supabase project is provisioned —
   URL + publishable anon key are safe to commit. Empty values keep the
   whole app working in demo mode (no analysis backend). */
export const SUPABASE_URL = 'https://jwubrtaacveavbkosgtf.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp3dWJydGFhY3ZlYXZia29zZ3RmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQwNjkyNTQsImV4cCI6MjA5OTY0NTI1NH0.asgKDt1pbZRPC7jAwhdzEyFaK2PwUG17SxTr2O25198';

export function backendConfigured(){
  return !!(SUPABASE_URL && SUPABASE_ANON_KEY);
}

/* The AI "after" photo: the visitor's own picture, edited to match the plan.
   Off since 2026-12-31. On the first paid tester's real pantry, one wording of
   the brief invented rows of products that were never on the shelves, and the
   corrected wording moved almost nothing. A picture of a kitchen the reader
   does not own costs the plan beside it its credibility, so the page shows
   only the drawn layout, which is built from the plan's own items.

   Nothing else was removed: the render-after function, the brief and the
   slider all still work. Turn this back on only after the brief has been
   scored over several runs per wording on several real photos, not on one. */
export const PHOTO_PREVIEW = false;

/* Specs that cover the slider and the render request switch it on for
   themselves, so that code stays tested while it is off for visitors. */
export function photoPreviewEnabled(){
  if(PHOTO_PREVIEW) return true;
  return typeof window!=='undefined' && /** @type {any} */ (window).__tmPhotoPreview===true;
}
