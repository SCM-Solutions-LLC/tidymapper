/* Renders assets/email/tidy.gif, the short scene at the top of the reminder
   email: strays hop into the bin that matches them, then a tick.

   It plays once and stops within 3 seconds. Mail apps give a reader no way to
   pause a picture, so it must never loop (WCAG 2.2.2), and it ends on the
   finished shelf. Apps that do not animate show the first frame, so that one
   has to make sense alone. The backdrop is the email card's colour, because a
   GIF's edges cannot fade into anything else.

   Run it again after changing the drawing (needs ffmpeg):
     node scripts/render-email-tidy.mjs
   (CHROMIUM_PATH=/opt/pw-browsers/chromium in the web sandbox.) */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [W, H, FPS, SECONDS] = [504, 140, 20, 2.9];
const out = fileURLToPath(new URL('../assets/email/tidy.gif', import.meta.url));

/* Runs in the page: the whole scene as SVG at second `t`. */
function scene(t) {
  const INK = '#23201c';
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const mix = (a, b, k) => a + (b - a) * k;
  const FLOOR = 116;
  const bins = [{ x: 100, c: '#8cc4f4' }, { x: 252, c: '#f4cc64' }, { x: 404, c: '#7fd6b0' }];
  // Drawn upright with the base at 0,0.
  const shapes = {
    jar: (c) => `<rect x="-11" y="-32" width="22" height="32" rx="5" fill="${c}"/><rect x="-8" y="-39" width="16" height="8" rx="2" fill="#fbf9f5"/>`,
    box: (c) => `<rect x="-14" y="-28" width="28" height="28" rx="2" fill="${c}"/><path d="M-14-19H14M0-28V-19" fill="none"/>`,
    bottle: (c) => `<path d="M-9 0V-24Q-9-30-4-32V-42H4V-32Q9-30 9-24V0Z" fill="${c}"/>`,
  };
  // from: where it was left; bin and dx: where it belongs; at: when it hops.
  const items = [
    { s: 'jar', bin: 1, dx: -20, from: 28, tilt: -13, at: 0.45 },
    { s: 'bottle', bin: 2, dx: -18, from: 166, tilt: 11, at: 0.65 },
    { s: 'box', bin: 0, dx: 18, from: 190, tilt: -9, at: 0.85 },
    { s: 'box', bin: 2, dx: 16, from: 316, tilt: 12, at: 1.05 },
    { s: 'bottle', bin: 0, dx: -18, from: 340, tilt: -12, at: 1.25 },
    { s: 'box', bin: 1, dx: 17, from: 474, tilt: 10, at: 1.45 },
  ];
  const HOP = 0.5;
  const drawnItems = items.map((it) => {
    const k = clamp((t - it.at) / HOP);
    const e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);
    const y = mix(FLOOR, FLOOR - 26, k) - Math.sin(Math.PI * k) * 52;
    return `<g transform="translate(${mix(it.from, bins[it.bin].x + it.dx, e)} ${y}) rotate(${mix(it.tilt, 0, e)})">${shapes[it.s](bins[it.bin].c)}</g>`;
  }).join('');
  const drawnBins = bins.map((b, i) => {
    // A small squash each time something lands in it.
    const dip = items.filter((it) => it.bin === i).reduce((d, it) => {
      const k = (t - it.at - HOP) / 0.2;
      return d + (k > 0 && k < 1 ? Math.sin(Math.PI * k) * 0.07 : 0);
    }, 0);
    return `<g transform="translate(${b.x} ${FLOOR}) scale(${1 + dip / 2} ${1 - dip})">`
      + '<path d="M-48-46H48L42 0H-42Z" fill="#fdfcfa"/>'
      + `<rect x="-25" y="-32" width="50" height="18" rx="3" fill="${b.c}" stroke-width="0"/><path d="M-15-23H15" stroke-width="2.6"/></g>`;
  }).join('');
  const p = clamp((t - 2.15) / 0.3);
  const pop = p === 0 ? 0 : 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;
  const tick = `<g transform="translate(476 34) scale(${pop})" stroke="none"><circle r="17" fill="#00663a"/><path d="M-7 0.5L-2 5.5L7.5-5" fill="none" stroke="#fff" stroke-width="3.4"/></g>`;
  return `<g stroke="${INK}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${drawnItems}${drawnBins}`
    + `<rect x="3" y="${FLOOR}" width="498" height="11" rx="3" fill="#cbbda5"/>${pop ? tick : ''}</g>`;
}

const dir = mkdtempSync(join(tmpdir(), 'tidy-'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  await page.setContent(`<body style="margin:0;background:#fbf9f5"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block"></svg>`);
  await page.addScriptTag({ content: `window.scene=${scene}` });
  for (let i = 0; i < Math.round(FPS * SECONDS); i++) {
    await page.evaluate((t) => { document.querySelector('svg').innerHTML = window.scene(t); }, i / FPS);
    writeFileSync(join(dir, `${String(i).padStart(3, '0')}.png`), await page.screenshot());
  }
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(dir, '%03d.png'),
    '-vf', 'split[a][b];[a]palettegen=max_colors=48:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    '-loop', '-1', out]);
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
