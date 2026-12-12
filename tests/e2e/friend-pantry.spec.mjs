import { test, expect } from './fixtures.mjs';
import { fileURLToPath } from 'node:url';
import { driveWizardToReview, mockAnalyzeSpace } from './helpers.mjs';

/* A real plan run at a friend's house (2026-12-12, iPhone): a reach-in pantry
   with kids and a dog. Three things went wrong on "Where things go", and this
   plan is shaped like the one the model returned there.

   1. The "keep high", "kid safe" and "lock or latch" badges sat inside the
      zone title as inline boxes with padding, so on a phone, where the title
      wraps, each one was drawn over the line above it.
   2. The title and the chips disagreed. The floor title said "Dental chews"
      with no chip for them, and the user's ticked "Canned goods" had no
      shelf that named it, so it fell to the eye-level snacks shelf, under a
      title that never mentioned it.
   3. "Also in your photo" offered "Cleaning and medicine bottles" and "Pet
      medication syringes", seen on the kids' shelf and the floor. One tap put
      them where they were seen. */

const PHOTO = fileURLToPath(new URL('../../assets/photos/ex-cab-before.webp', import.meta.url));

const row = (level, icon, zone, eye, shelfIndex, items, flag = null, surface = 'shelf') => ({
  level, icon, zone, why: 'Placed for how often it is used.', eye, shelfIndex, surface,
  safety: { flag, why: flag ? 'Placed with the household in mind.' : null },
  items: items.map((name) => ({ name, size: 'm', flags: [] })),
});

export const FRIEND_PLAN = {
  spaceType: 'Pantry',
  summary: 'A reach-in pantry shared by kids and a dog.',
  categories: ['Snacks', 'Breakfast', 'Baking', "Kids' snacks"],
  map: [
    row('Overhead shelf: bulky storage', 'up', 'Picnic basket · Lunch bags · Party cups', false, 0, ['Picnic basket', 'Lunch bags', 'Party cups'], 'keep-high'),
    row('Top shelf: snacks and breakfast', 'eye', 'Granola bars · Crackers · Breakfast cereal · Protein powder', true, 1, ['Granola bars', 'Crackers', 'Cereal bags', 'Protein powder']),
    row('Second shelf: condiments and baking', 'middle', 'Sauces · Baking mixes · Sweets jar', false, 2, ['Hot sauces', 'Nut butters', 'Baking boxes', 'Candy jar']),
    row('Third shelf: grains, legumes, oils', 'middle', 'Beans · Lentils · Rice · Oils and dressings', false, 3, ['Bean and lentil jars', 'Oil and vinegar bottles']),
    row("Bottom shelf: kids' snacks", 'down', "Kids' snack packs · Drink mix · Ziploc bags", false, 4, ["Kids' snack packs", 'Drink mix', 'Ziploc boxes'], 'kid-safe'),
    row('Floor: pet food and overflow', 'down', 'Dog food bins · Dental chews · Bulk overflow', false, 5, ['Dog food bins', 'Bulk overflow bag'], 'lock-or-latch', 'floor'),
  ],
  geometry: { unit: 'in', width: 36, height: 84, depth: 16, shelfCount: 6, shelfYFracs: [0.08, 0.24, 0.4, 0.56, 0.74, 0.94], estimated: false },
  layout: { type: 'shelves', sections: [] },
  safetyNotes: ["Kids' snacks stay on the lowest shelf, away from jars and glass."],
  productNeeds: [],
  steps: [
    { task: 'Empty the shelves', time: '10 min', why: 'A clear shelf is easier to plan.' },
    { task: 'Group like with like', time: '10 min', why: 'You stop buying duplicates.' },
    { task: 'Put snacks at eye level', time: '5 min', why: 'Daily items stay in reach.' },
    { task: 'Decant beans and lentils into jars', time: '15 min', why: 'You see what is running low.' },
    { task: 'Move dog food into a lidded bin', time: '5 min', why: 'It stays sealed.' },
    { task: 'Label the fronts', time: '10 min', why: 'Everyone can put things back.' },
  ],
  spotted: [
    { name: 'Superman toaster toy', row: 4 },
    { name: 'Insulated lunch bags', row: 0 },
    { name: 'Cleaning and medicine bottles', row: 4 },
    { name: 'Pet medication syringes', row: 5 },
  ],
  time: '45-60 min',
  cost: '$0',
};

const TICKED = ['Snacks', 'Breakfast', 'Canned goods', 'Baking'];

async function buildFriendPlan(page) {
  await mockAnalyzeSpace(page, FRIEND_PLAN);
  await driveWizardToReview(page, { photo: PHOTO, cats: TICKED });
  await page.locator('#flow-next').click();          // review → build
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
}

const rowFor = (page, idx) => page.locator(`#res-map .shelf[data-row="${idx}"]`);

test.describe('a phone-width plan', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });

  test('no safety badge is drawn over the zone title', async ({ page }) => {
    await buildFriendPlan(page);
    const shot = process.env.SHOT_DIR;
    // SHOT_DIR=<dir> saves the map for a before/after picture.
    if (shot) {
      await rowFor(page, 0).scrollIntoViewIfNeeded();
      await page.locator('#res-map').screenshot({ path: `${shot}/map-390.png` });
    }
    for (const idx of [0, 4, 5]) {
      const shelf = rowFor(page, idx);
      await shelf.scrollIntoViewIfNeeded();
      const badge = shelf.locator('.safety-tag, .zone .tag').first();
      await expect(badge).toBeVisible();
      /* The badge's box against every line box of the title text: a Range
         over the title's text node gives one rect per wrapped line. */
      const overlap = await shelf.evaluate((el) => {
        const zone = el.querySelector('.zone');
        const tag = el.querySelector('.safety-tag, .zone .tag');
        const t = tag.getBoundingClientRect();
        const range = document.createRange();
        const text = [...zone.childNodes].find((n) => n.nodeType === 3);
        range.selectNodeContents(text);
        return [...range.getClientRects()].some((r) => r.width > 0
          && r.left < t.right && t.left < r.right && r.top < t.bottom - 1 && t.top < r.bottom - 1);
      });
      expect(overlap, `row ${idx}: the badge covers its title`).toBe(false);
    }
  });
});

test('every thing the title names has a chip, and a ticked category gets a shelf that names it', async ({ page }) => {
  await buildFriendPlan(page);
  const chips = (idx) => rowFor(page, idx).locator('.mi').allTextContents();
  // The floor title's dental chews are on the floor's chips.
  expect(await chips(5)).toContain('Dental chews');
  // Canned goods goes with the beans and lentils, not with the snacks, and
  // the shelf it went to says so in its title.
  expect(await chips(1)).not.toContain('Canned goods');
  expect(await chips(3)).toContain('Canned goods');
  await expect(rowFor(page, 3).locator('.zone')).toContainText('Canned goods');
});

test('cleaning and medicine bottles from the photo go up high, not onto the shelf they were seen on', async ({ page }) => {
  await buildFriendPlan(page);
  const spotted = page.locator('#res-spotted');
  for (const name of ['Cleaning and medicine bottles', 'Pet medication syringes']) {
    await spotted.locator('.spot-chip', { hasText: name }).click();
    await expect(spotted.locator('.spot-chip', { hasText: name })).toHaveAttribute('aria-pressed', 'true');
    // On the overhead keep-high shelf, and nowhere near the kids' shelf or the floor.
    await expect(rowFor(page, 0).locator('.mi', { hasText: name })).toHaveCount(1);
    await expect(page.locator('#res-map .mi', { hasText: name })).toHaveCount(1);
  }
  // A harmless thing still goes where it was seen.
  await spotted.locator('.spot-chip', { hasText: 'Superman toaster toy' }).click();
  await expect(rowFor(page, 4).locator('.mi', { hasText: 'Superman toaster toy' })).toHaveCount(1);
});
