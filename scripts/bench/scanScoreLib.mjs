/* Pure scoring for a scan-space benchmark run. No I/O, no network: the CLI in
   scan-score.mjs reads the files and prints; tests/scan-score.test.mjs calls
   these directly.

   What round 2 got wrong, and what each piece here is for:

   - Claim identity. A claim was its bare name, held in a Set, so two entries
     with one name (cereal on shelf 1 and cereal on shelf 3) were one claim.
     Now each raw claim has an id: name, place, and an occurrence index when
     the same name repeats in the same place.

   - Completeness. A claim the review never named counted as supported, so
     precision was a PASS by default. Every raw claim now needs a verdict
     (supported, fp, duplicate or ambiguous). If any lacks one, strict
     precision is BLOCKED and only a provisional number is given, labelled so.

   - One verdict per claim. A claim named as both fp and duplicate was
     subtracted twice. A claim gets exactly one verdict; a review that gives
     it two is a review error and is reported, not silently resolved.

   - Lineage. The validated stage matched claims by name, so a raw claim the
     normalizer merged under another name ("Canned black beans" into "Black
     beans (cans)") lost its evidence. Each validated item now carries the raw
     claims it came from (its own name, plus seenAs), and is judged by them.

   - Raw and validated stay separate, and so do billed and uncached cost. */

/** @typedef {{ id: string, name: string, kind: 'item'|'container', wall: string|null, shelf: number|null, flags: string[] }} Claim */

const placeOf = (i) => `${i.wall || '-'}/${Number.isInteger(i.shelf) ? i.shelf : '-'}`;

/** Raw claims with unique ids. @returns {Claim[]} */
export function claimsOf(scan) {
  if (!scan) return [];
  const seen = new Map();
  const out = [];
  for (const i of scan.items || []) {
    const name = String(i.name);
    const base = `${name}@${placeOf(i)}`;
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    out.push({ id: n === 1 ? base : `${base}#${n}`, name, kind: 'item', wall: i.wall || null, shelf: Number.isInteger(i.shelf) ? i.shelf : null, flags: i.flags || [] });
  }
  for (const c of scan.containers || []) {
    const name = `container:${c.type}`;
    const n = (seen.get(name) || 0) + 1;
    seen.set(name, n);
    out.push({ id: n === 1 ? name : `${name}#${n}`, name, kind: 'container', wall: null, shelf: null, flags: [] });
  }
  return out;
}

/* A review names claims either by full id or by bare name. A bare name is
   allowed only when exactly one raw claim carries it: otherwise it is
   ambiguous and must be written as an id. */
export function resolveRef(ref, claims) {
  const exact = claims.filter((c) => c.id === ref);
  if (exact.length) return { ids: exact.map((c) => c.id) };
  const byName = claims.filter((c) => c.name === ref);
  if (byName.length === 1) return { ids: [byName[0].id] };
  if (byName.length > 1) return { ambiguous: byName.map((c) => c.id) };
  return { unknown: true };
}

const VERDICTS = ['supported', 'fp', 'duplicate', 'ambiguous'];

/* One verdict per raw claim. Sources, in order of the review format:
   `verdicts` {ref: verdict} (new, explicit), then the older lists: `fp`,
   `duplicates`, `supported`, and any claim cited in `recognized` (citing a
   claim as evidence is a supported verdict). */
export function verdictsFor(claims, j) {
  const errors = [];
  /** @type {Map<string, Set<string>>} */
  const given = new Map();
  const give = (ref, v, where) => {
    const r = resolveRef(ref, claims);
    if (r.unknown) { errors.push(`${where}: "${ref}" is not a claim in the raw answer`); return; }
    if (r.ambiguous) { errors.push(`${where}: "${ref}" matches ${r.ambiguous.length} claims; name one by id (${r.ambiguous.join(', ')})`); return; }
    for (const id of r.ids) {
      if (!given.has(id)) given.set(id, new Set());
      given.get(id).add(v);
    }
  };
  for (const [ref, v] of Object.entries(j.verdicts || {})) {
    if (!VERDICTS.includes(v)) { errors.push(`verdicts: "${ref}" has unknown verdict "${v}"`); continue; }
    give(ref, v, 'verdicts');
  }
  for (const ref of Object.keys(j.fp || {})) give(ref, 'fp', 'fp');
  for (const ref of Object.keys(j.duplicates || {})) give(ref, 'duplicate', 'duplicates');
  for (const ref of j.supported || []) give(ref, 'supported', 'supported');
  for (const [g, refs] of Object.entries(j.recognized || {})) for (const ref of refs) give(ref, 'supported', `recognized.${g}`);

  const verdict = new Map();
  const conflicts = [];
  for (const c of claims) {
    const v = given.get(c.id);
    if (!v) continue;
    if (v.size > 1) { conflicts.push(`${c.id}: ${[...v].join(' and ')}`); continue; }
    verdict.set(c.id, [...v][0]);
  }
  const unreviewed = claims.filter((c) => !given.has(c.id)).map((c) => c.id);
  return { verdict, unreviewed, conflicts, errors };
}

/* Which raw claims each validated item came from. normalizeScan keeps the
   first copy's name and records other names in seenAs; a same-name copy is
   merged without a seenAs entry, so names are compared by nameKey. Places
   must be compatible: a raw claim on shelf 3 did not become an item on
   shelf 1. Raw claims that reach no validated item were dropped. */
export function lineage(rawClaims, validatedScan, nameKey) {
  const items = (validatedScan && validatedScan.items) || [];
  const taken = new Set();
  const fits = (raw, v) => (raw.wall == null || v.wall == null || raw.wall === v.wall)
    && (raw.shelf == null || v.shelf == null || raw.shelf === v.shelf);
  const out = items.map((v) => ({ item: v, sources: [] }));
  for (const raw of rawClaims.filter((c) => c.kind === 'item')) {
    const k = nameKey(raw.name);
    const hit = out.find(({ item }) => [item.name, ...(item.seenAs || [])].some((n) => nameKey(n) === k) && fits(raw, item));
    if (hit) { hit.sources.push(raw.id); taken.add(raw.id); }
  }
  const containers = ((validatedScan && validatedScan.containers) || []).map((c) => {
    const id = rawClaims.find((r) => r.kind === 'container' && r.name === `container:${c.type}` && !taken.has(r.id));
    if (id) taken.add(id.id);
    return { item: c, sources: id ? [id.id] : [] };
  });
  const dropped = rawClaims.filter((c) => !taken.has(c.id)).map((c) => c.id);
  return { entries: [...out, ...containers], dropped };
}

/* Score one stage. `units` are what the stage shows the user: raw claims for
   the raw stage, validated entries (each with its source raw claims) for the
   validated one. A validated entry is supported if any source is; it is a
   duplicate if it shares all its sources' truth with an entry already
   counted; fp only if every source is fp. */
export function scoreStage(units, verdict, unreviewed, truthGroups, recognized) {
  const unrev = new Set(unreviewed);
  const supportedGroups = new Set();
  let supported = 0, fp = 0, dup = 0, ambiguous = 0, pending = 0;
  for (const u of units) {
    const vs = u.sources.map((id) => (unrev.has(id) ? 'unreviewed' : verdict.get(id) || 'conflict'));
    if (vs.includes('supported')) supported++;
    else if (vs.includes('ambiguous')) ambiguous++;
    else if (vs.includes('unreviewed') || vs.includes('conflict') || !vs.length) pending++;
    else if (vs.includes('duplicate')) dup++;
    else fp++;
  }
  for (const [g, refs] of Object.entries(recognized)) {
    if (units.some((u) => u.sources.some((id) => refs.includes(id)))) supportedGroups.add(g);
  }
  const total = units.length;
  const decided = supported + fp + dup + ambiguous;
  const complete = pending === 0;
  return {
    claims: total, supported, fp, duplicates: dup, ambiguous, unreviewed: pending,
    // Ambiguous claims are neither credit nor penalty: out of the denominator.
    precision: complete && decided - ambiguous > 0 ? supported / (decided - ambiguous) : null,
    precisionStatus: complete ? 'SCORED' : 'BLOCKED',
    provisionalPrecision: total - ambiguous > 0 ? (supported + pending) / (total - ambiguous) : null,
    recall: truthGroups.length ? truthGroups.filter((g) => supportedGroups.has(g)).length / truthGroups.length : null,
    missed: truthGroups.filter((g) => !supportedGroups.has(g)),
  };
}

/* Cost as billed (cache reads and writes at their own rates) and as it
   would have been with no cache at all. They differ only when the cache was
   hit, and a report must say which one it quotes. */
export function costOf(rec) {
  const billed = Number.isFinite(rec.costUsd) ? rec.costUsd : null;
  const uncached = Number.isFinite(rec.uncachedCostUsd) ? rec.uncachedCostUsd : billed;
  const u = rec.usage || {};
  const cacheHit = (u.cache_read_input_tokens || 0) > 0;
  return { billedUsd: billed, uncachedUsd: uncached, cacheHit };
}

/* Score one run record against its truth and review. Returns BLOCKED, with
   reasons, whenever the evidence to score it is missing or inconsistent:
   no truth, no review, no raw answer, or review errors. */
export function scoreRecord(rec, t, j, { normalizeScan, nameKey, allowed }) {
  const base = { key: rec.key, case: rec.case, model: rec.model, rep: rec.rep, latencyMs: rec.latencyMs, cost: costOf(rec), stopReason: rec.stopReason ?? null };
  if (!t) return { ...base, status: 'BLOCKED', reasons: ['no truth for this case'] };
  if (!j) return { ...base, status: 'BLOCKED', reasons: ['no semantic review'] };
  if (!rec.rawScan) return { ...base, status: 'BLOCKED', reasons: [`no raw answer (http ${rec.httpStatus ?? '?'}, ${rec.stopReason ?? 'no stop reason'})`] };
  const raw = claimsOf(rec.rawScan);
  const { verdict, unreviewed, conflicts, errors } = verdictsFor(raw, j);
  if (errors.length || conflicts.length) return { ...base, status: 'BLOCKED', reasons: [...errors, ...conflicts.map((c) => `two verdicts for ${c}`)] };

  const recognized = {};
  for (const [g, refs] of Object.entries(j.recognized || {})) recognized[g] = refs.flatMap((r) => resolveRef(r, raw).ids || []);
  const groups = t.groups.map((g) => g.id);
  const organizerGroups = (t.containersRequired || []).map((g) => g.id);

  const rawUnits = raw.map((c) => ({ id: c.id, sources: [c.id] }));
  const validatedScan = normalizeScan(rec.rawScan, allowed);
  const lin = lineage(raw, validatedScan, nameKey);
  const rawScore = scoreStage(rawUnits, verdict, unreviewed, groups, recognized);
  const valScore = scoreStage(lin.entries, verdict, unreviewed, groups, recognized);
  const orgRaw = organizerGroups.length ? scoreStage(rawUnits, verdict, unreviewed, organizerGroups, recognized).recall : null;
  return {
    ...base,
    status: rawScore.precisionStatus === 'BLOCKED' ? 'BLOCKED' : 'SCORED',
    reasons: unreviewed.length ? [`${unreviewed.length} raw claim(s) have no verdict: ${unreviewed.join(', ')}`] : [],
    raw: { ...rawScore, organizerRecall: orgRaw },
    validated: { ...valScore, droppedRawClaims: lin.dropped },
    structure: {
      seenSetup: rec.rawScan.seenSetup ?? null,
      setupOk: ((t.structure || {}).setupOk || []).includes(rec.rawScan.seenSetup ?? null),
      shelfCount: rec.rawScan.shelfCount ?? null,
      shelfCountOk: ((t.structure || {}).shelfCountOk || []).includes(rec.rawScan.shelfCount),
    },
    invented: (j.invented || []).length,
    hazardFalseFlags: (j.hazardFalseFlags || []).length,
  };
}
