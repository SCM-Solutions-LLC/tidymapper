// Collapse qa-results/qa-log.jsonl into one line per case and size.
// Usage: node scripts/qa/summarize.mjs [log] > results.md
import fs from 'node:fs';
const log = process.argv[2] || 'qa-results/qa-log.jsonl';
const rows = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const last = new Map();
for (const r of rows) last.set(`${r.id}|${r.project}`, r);
const ids = [...new Set([...last.values()].map((r) => r.id))];
const sizes = ['phone', 'ipad', 'desktop'];
const verdict = (r) => !r ? '—' : r.findings.some((x) => x.startsWith('BLOCKED')) ? 'Blocked'
  : r.findings.filter((x) => !/^note:|^plan wording:/.test(x)).length ? 'Fail' : 'Pass';
const out = ['| Case | Phone | iPad | Desktop | Findings |', '|---|---|---|---|---|'];
const tally = { Pass: 0, Fail: 0, Blocked: 0 };
for (const id of ids) {
  const per = sizes.map((s) => last.get(`${id}|${s}`));
  per.forEach((r) => { const v = verdict(r); if (tally[v] !== undefined) tally[v]++; });
  const notes = [...new Set(per.flatMap((r, i) => (r ? r.findings.map((x) => x) : [])))];
  out.push(`| ${id} | ${per.map(verdict).join(' | ')} | ${notes.join('<br>').replace(/\|/g, '/') || ''} |`);
}
console.log(`Runs: ${tally.Pass} pass, ${tally.Fail} fail, ${tally.Blocked} blocked\n`);
console.log(out.join('\n'));
