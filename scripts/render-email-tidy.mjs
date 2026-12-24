/* Renders assets/email/tidy-<space>.gif, the short scene at the top of the
   reminder email: one for every kind of space, showing that space being
   tidied. A new space needs a scene here (tests/reminder.test.mjs checks).

   Each plays once and stops within 3 seconds. Mail apps give a reader no way
   to pause a picture, so it must never loop (WCAG 2.2.2), and it ends on the
   finished space. Apps that do not animate show the first frame, so that one
   has to make sense alone. The backdrop is the email card's colour, because a
   GIF's edges cannot fade into anything else.

   Run it again after changing a drawing (needs ffmpeg):
     node scripts/render-email-tidy.mjs [space ...]
   (CHROMIUM_PATH=/opt/pw-browsers/chromium in the web sandbox.) */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [W, H, FPS, SECONDS] = [504, 206, 20, 2.9];
const FLOOR = 196;
const INK = '#23201c';
const PAPER = '#fdfcfa';
const WOOD = '#cbbda5';
const [BLUE, AMBER, MINT, CORAL] = ['#8cc4f4', '#f4cc64', '#7fd6b0', '#f6977f'];

const rect = (x, y, w, h, fill, r = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const path = (d, fill = 'none') => `<path d="${d}" fill="${fill}"/>`;
const board = (x, y, w) => rect(x, y, w, 7, WOOD);

/* Things, upright. Most stand on 0,0. Tools and cutlery turn about their
   middle, and a tee hangs from 0,0. */
const THINGS = {
  jar: (c) => rect(-12, -30, 24, 30, c, 5) + rect(-9, -37, 18, 8, PAPER),
  can: (c) => rect(-11, -28, 22, 28, c, 3) + path('M-11-20H11M-11-8H11'),
  box: (c) => rect(-13, -42, 26, 42, c) + rect(-7, -32, 14, 12, PAPER),
  bottle: (c) => path('M-9 0V-24Q-9-30-4-32V-42H4V-32Q9-30 9-24V0Z', c),
  carton: (c) => path('M-11 0V-28L-6-40H6L11-28V0Z', PAPER) + path('M-11-28H11') + rect(-11, -19, 22, 11, c, 0),
  tub: (c) => rect(-17, -17, 34, 17, PAPER, 4) + rect(-19, -23, 38, 7, c, 3),
  pot: (c) => rect(-23, -26, 46, 26, c, 5) + path('M-23-18H-29M23-18H29'),
  lid: (c) => path('M-25 0Q-23-10 0-10Q23-10 25 0Z', c) + rect(-4, -16, 8, 6, PAPER),
  plate: (c) => rect(-24, -6, 48, 6, c, 3),
  glass: (c) => path('M-10-28H10L7 0H-7Z', c),
  apple: (c) => path('M0-20C-14-27-17-2-5 0Q0-2 5 0C17-2 14-27 0-20Q0-25 4-28', c),
  carrot: (c) => path('M-20-6Q-20-13-12-13L18-6L-12 1Q-20 0-20-6Z', c) + path('M-20-6L-28-12M-20-6L-29-4'),
  tee: (c) => path('M0 0Q5 0 4 5L0 9') + path('M-9 10L-27 19L-21 34L-14 31V70H14V31L21 34L27 19L9 10Q0 18-9 10Z', c),
  shoe: (c) => path('M-15 0V-14Q-9-9-3-14L4-8Q16-7 16 0Z', c),
  folded: (c) => rect(-21, -36, 42, 36, c, 4) + path('M-8-36Q0-25 8-36'),
  towel: (c) => rect(-29, -13, 58, 13, c, 5) + path('M-29-6.5H20'),
  ball: (c) => `<circle cy="-15" r="15" fill="${c}"/>` + path('M-15-15H15M0-30V0'),
  tote: (c) => path('M-29-26H29L25 0H-25Z', c) + rect(-32, -33, 64, 8, PAPER, 3),
  paint: (c) => rect(-14, -28, 28, 28, PAPER, 2) + rect(-14, -20, 28, 12, c, 0) + path('M-14-28Q0-44 14-28'),
  fork: (c) => path('M-3 0H3L4 56H-4Z', c) + path('M-9-56V-26Q-9-8 0-8Q9-8 9-26V-56M0-56V-10'),
  knife: (c) => rect(-5, 4, 10, 52, c, 4) + path('M-5 4V-46Q-4-56 3-56Q7-40 5 4Z', PAPER),
  spoon: (c) => rect(-3, -20, 6, 76, c, 3) + `<ellipse cy="-36" rx="11" ry="20" fill="${c}"/>`,
  spatula: (c) => rect(-3, -14, 6, 70, WOOD, 3) + rect(-12, -56, 24, 42, c, 4) + path('M-4-48V-24M4-48V-24'),
  hammer: (c) => rect(-4, -20, 8, 60, WOOD, 3) + path('M-20-36H12Q20-36 20-28V-20H-20Z', c),
  driver: (c) => rect(-7, 6, 14, 32, c, 5) + path('M0 6V-34M-3-34H3'),
  wrench: (c) => path('M-5 38V-14Q-15-20-12-36L-5-28H5L12-36Q15-20 5-14V38Q0 43-5 38Z', c),
  saw: (c) => path('M-9 8L-5-38H9L13 8Z', PAPER) + rect(-13, 8, 30, 28, c, 7) + rect(-4, 17, 12, 10, PAPER, 4),
};

/* back and front are drawn once, behind and before the things. An item is
   [thing, colour, x, y, tilt, to x, to y, hop height]; it starts out of place
   and lands upright. A small hop is something being straightened. */
const still = (thing, c, x, y) => `<g transform="translate(${x} ${y})">${THINGS[thing](c)}</g>`;
const floor = path(`M4 ${FLOOR}H500`);
const bin = (x, y, w, h, c) => path(`M${x - w / 2} ${y - h}H${x + w / 2}L${x + w / 2 - 5} ${y}H${x - w / 2 + 5}Z`, PAPER)
  + `<rect x="${x - 15}" y="${y - h / 2 - 6}" width="30" height="12" rx="3" fill="${c}" stroke="none"/>`;

const SCENES = {
  pantry: {
    back: floor + rect(152, 8, 200, 188, PAPER, 4) + board(152, 64, 200) + board(152, 126, 200) + board(152, 189, 200)
      + still('jar', MINT, 176, 64) + still('jar', MINT, 206, 64) + still('can', BLUE, 176, 126) + still('box', AMBER, 326, 126),
    items: [
      ['can', BLUE, 124, 196, -14, 204, 126, 40], ['box', AMBER, 386, 196, 12, 294, 126, 40],
      ['bottle', CORAL, 32, 196, -12, 298, 64, 26], ['jar', MINT, 424, 196, 14, 236, 64, 30],
      ['can', BLUE, 80, 196, 13, 232, 126, 40], ['bottle', CORAL, 468, 196, -11, 324, 64, 26],
    ],
    front: bin(204, 189, 76, 34, CORAL) + bin(300, 189, 76, 34, BLUE),
  },
  // The step it goes with: match lids to their containers.
  cabinet: {
    back: rect(102, 8, 300, 136, PAPER, 4) + board(102, 70, 300) + board(102, 137, 300) + rect(4, 189, 496, 8, WOOD)
      + still('plate', BLUE, 160, 70) + still('plate', BLUE, 160, 64) + still('glass', MINT, 298, 70) + still('glass', MINT, 326, 70)
      + still('pot', CORAL, 158, 137) + still('pot', AMBER, 252, 137) + still('pot', MINT, 346, 137),
    items: [
      ['lid', AMBER, 60, 189, -8, 252, 111, 30], ['lid', MINT, 170, 189, 9, 346, 111, 30],
      ['lid', CORAL, 440, 189, 8, 158, 111, 30], ['plate', BLUE, 252, 189, 0, 160, 58, 14],
      ['glass', MINT, 366, 189, -10, 354, 70, 14], ['plate', BLUE, 312, 186, -7, 160, 52, 14],
    ],
  },
  drawers: {
    back: rect(102, 8, 300, 172, PAPER, 5) + rect(92, 180, 320, 18, WOOD, 4) + path('M228 189H276')
      + path('M162 8V180M222 8V180M282 8V180M342 8V180'),
    items: [
      ['fork', BLUE, 150, 70, 62, 120, 94, 16], ['knife', CORAL, 236, 120, -58, 180, 94, 16],
      ['spoon', AMBER, 330, 62, 74, 240, 94, 16], ['spatula', MINT, 60, 110, -24, 312, 94, 30],
      ['fork', BLUE, 346, 130, -48, 144, 94, 16], ['spoon', AMBER, 176, 134, 82, 265, 94, 16],
      ['knife', CORAL, 448, 100, 22, 205, 94, 30], ['spatula', MINT, 262, 54, -70, 372, 94, 16],
    ],
  },
  fridge: {
    back: floor + rect(150, 6, 170, 190, PAPER, 8) + rect(159, 14, 152, 128, '#e6f2fb', 3) + path('M159 56H311M159 100H311')
      + path('M320 10L402 22V152L320 142Z', PAPER) + path('M330 62L394 68M330 118L394 126')
      + path('M150 150H320M210 164H260') + still('tub', MINT, 184, 56) + still('bottle', AMBER, 348, 63) + still('carton', BLUE, 288, 100),
    items: [
      ['tub', MINT, 122, 196, -9, 228, 56, 30], ['apple', CORAL, 78, 196, 14, 184, 142, 60],
      ['bottle', AMBER, 430, 196, 12, 374, 66, 30], ['carton', BLUE, 32, 196, -12, 260, 100, 40],
      ['carrot', CORAL, 470, 190, -16, 274, 138, 60], ['tub', MINT, 124, 173, 11, 192, 100, 30],
      ['apple', CORAL, 398, 196, -14, 218, 142, 60],
    ],
  },
  closet: {
    back: floor + rect(102, 8, 300, 188, PAPER, 4) + board(102, 40, 300) + still('towel', AMBER, 146, 40) + still('towel', AMBER, 146, 27)
      + still('towel', MINT, 218, 40) + still('tote', CORAL, 350, 40) + path('M102 58H402')
      + still('tee', BLUE, 146, 56) + still('tee', BLUE, 198, 56),
    items: [
      ['tee', MINT, 62, 126, -34, 302, 56, 20], ['shoe', CORAL, 128, 192, -16, 236, 194, 30],
      ['tee', BLUE, 262, 124, 38, 250, 56, 6], ['shoe', CORAL, 430, 194, 12, 274, 194, 40],
      ['tee', MINT, 452, 120, 30, 354, 56, 20],
    ],
  },
  dresser: {
    back: floor + rect(132, 70, 240, 116, WOOD, 4) + path('M146 186V196M358 186V196'),
    items: [
      ['folded', BLUE, 88, 196, -12, 166, 84, 30], ['folded', AMBER, 408, 196, 10, 252, 84, 30],
      ['folded', BLUE, 40, 196, 9, 209, 84, 30], ['folded', MINT, 462, 196, -11, 338, 84, 30],
      ['folded', AMBER, 72, 162, 14, 295, 84, 24],
    ],
    front: rect(126, 72, 252, 38, PAPER, 3) + rect(142, 116, 220, 30, PAPER, 3) + rect(142, 151, 220, 30, PAPER, 3)
      + path('M232 91H272M236 131H268M236 166H268'),
  },
  bathroom: {
    back: floor + rect(200, 4, 104, 48, '#e6f2fb', 5) + path('M252 80V66H266V71') + rect(112, 80, 280, 11, WOOD, 3)
      + rect(124, 91, 256, 99, PAPER, 2) + path('M240 91V116Q240 128 252 128Q264 128 264 140V190'),
    items: [
      ['bottle', BLUE, 134, 80, -10, 154, 178, 20], ['jar', CORAL, 174, 80, 9, 320, 178, 20],
      ['bottle', MINT, 330, 80, 12, 206, 178, 20], ['bottle', BLUE, 60, 196, -12, 180, 178, 50],
      ['jar', CORAL, 440, 196, 13, 350, 178, 50], ['jar', AMBER, 372, 80, -9, 291, 178, 20],
    ],
    front: bin(180, 188, 92, 34, BLUE) + bin(322, 188, 92, 34, CORAL),
  },
  linen: {
    back: floor + rect(152, 8, 200, 188, PAPER, 4) + board(152, 64, 200) + board(152, 126, 200) + board(152, 189, 200)
      + still('towel', BLUE, 202, 64) + still('towel', MINT, 302, 64) + still('towel', AMBER, 202, 126)
      + still('towel', CORAL, 302, 126) + still('towel', BLUE, 202, 189),
    items: [
      ['towel', BLUE, 210, 49, -9, 202, 51, 5], ['towel', AMBER, 84, 192, 8, 202, 113, 40],
      ['towel', CORAL, 292, 111, 10, 302, 113, 5], ['towel', MINT, 420, 192, -9, 302, 51, 24],
      ['towel', BLUE, 78, 176, -10, 202, 176, 50], ['towel', CORAL, 432, 175, 8, 302, 100, 40],
      ['towel', AMBER, 40, 196, 0, 202, 100, 40],
    ],
    front: bin(302, 189, 74, 36, MINT),
  },
  garage: {
    back: floor + path('M122 8V196M382 8V196') + board(112, 64, 280) + board(112, 126, 280) + board(112, 184, 280)
      + still('tote', BLUE, 162, 64) + still('tote', AMBER, 162, 126) + still('paint', MINT, 344, 126),
    items: [
      ['tote', BLUE, 56, 196, -7, 236, 64, 22], ['ball', CORAL, 414, 196, 60, 302, 166, 70],
      ['paint', MINT, 110, 196, 12, 308, 126, 40], ['tote', AMBER, 452, 196, 7, 236, 126, 40],
      ['ball', AMBER, 58, 163, -50, 338, 166, 60], ['paint', MINT, 460, 163, -10, 320, 64, 30],
    ],
    front: bin(320, 184, 96, 30, CORAL) + bin(172, 184, 84, 40, BLUE),
  },
  workbench: {
    back: floor + rect(112, 6, 280, 104, PAPER, 4)
      + Array.from({ length: 36 }, (_, i) => `<circle cx="${132 + (i % 12) * 21.8}" cy="${24 + Math.floor(i / 12) * 34}" r="1.6" fill="${WOOD}" stroke="none"/>`).join('')
      + rect(82, 138, 340, 11, WOOD, 3) + path('M100 149V196M404 149V196') + board(100, 184, 304)
      + still('tote', BLUE, 170, 184),
    items: [
      ['hammer', CORAL, 150, 122, 84, 152, 56, 14], ['wrench', BLUE, 352, 128, -86, 262, 58, 14],
      ['driver', AMBER, 236, 130, 88, 210, 58, 14], ['saw', MINT, 458, 158, 24, 318, 58, 24],
      ['can', CORAL, 50, 196, -13, 300, 184, 34], ['driver', AMBER, 286, 130, -88, 366, 58, 14],
      ['can', CORAL, 452, 196, 12, 330, 184, 34],
    ],
  },
};

const clamp = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, k) => a + (b - a) * k;

/* The whole scene as SVG at second `t`. */
function frame({ back, items, front = '' }, t) {
  const HOP = 0.5;
  const [first, last] = [0.4, 1.6];
  const behind = [];
  const before = [];
  items.forEach(([thing, c, x, y, tilt, toX, toY, hop], i) => {
    const k = clamp((t - mix(first, last, i / (items.length - 1))) / HOP);
    const e = k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);
    const at = `translate(${mix(x, toX, e)} ${mix(y, toY, e) - Math.sin(Math.PI * k) * hop}) rotate(${mix(tilt, 0, e)})`;
    // In the open while it travels, then down behind a bin or drawer front.
    (k > 0.7 ? behind : before).push(`<g transform="${at}">${THINGS[thing](c)}</g>`);
  });
  const p = clamp((t - 2.15) / 0.3);
  const pop = p === 0 ? 0 : 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;
  const tick = `<g transform="translate(478 26) scale(${pop})" stroke="none"><circle r="19" fill="#00663a"/><path d="M-8 0.5L-2.5 6L8.5-5.5" fill="none" stroke="#fff" stroke-width="3.8"/></g>`;
  return `<g stroke="${INK}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${back}${behind.join('')}${front}${before.join('')}${pop ? tick : ''}</g>`;
}

const wanted = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(SCENES);
const dir = mkdtempSync(join(tmpdir(), 'tidy-'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  await page.setContent(`<body style="margin:0;background:#fbf9f5"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block"></svg>`);
  for (const space of wanted) {
    if (!SCENES[space]) throw new Error(`no scene for "${space}"`);
    for (let i = 0; i < Math.round(FPS * SECONDS); i++) {
      await page.evaluate((svg) => { document.querySelector('svg').innerHTML = svg; }, frame(SCENES[space], i / FPS));
      writeFileSync(join(dir, `${String(i).padStart(3, '0')}.png`), await page.screenshot());
    }
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(dir, '%03d.png'),
      '-vf', 'split[a][b];[a]palettegen=max_colors=48:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
      '-loop', '-1', fileURLToPath(new URL(`../assets/email/tidy-${space}.gif`, import.meta.url))]);
  }
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
