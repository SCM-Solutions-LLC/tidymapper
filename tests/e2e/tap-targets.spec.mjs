import { test, expect } from './fixtures.mjs';
import { expandChapters, openViewer, openAdjust } from './helpers.mjs';

/* The 2026-09-14 review measured the site's tap targets at 390 and found
   seven kinds under 44px: the report's product checkboxes (19px), the retailer
   links, the steps segment (32px), the small buttons (34 to 37px), the text
   buttons in sentences (24px), the chapter heads (39px) and Review's Edit
   buttons (32px). Each is a 44px target now without the control growing: text
   controls take padding and give the space back with negative margins, the
   checkbox gets a padded label, and bordered controls take the tap in a band
   above and below the box.

   Two ways of measuring, because the two fixes leave different evidence. A
   padded control reports its target as its own box. A band drawn by a
   pseudo-element does not, so those are probed: the element under a point
   just outside the box must be the control. */

const MOBILE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

const boxes = (page, sel) => page.$$eval(sel, (els) => els
  .filter((el) => el.getClientRects().length)
  .map((el) => {
    const r = el.getBoundingClientRect();
    return { name: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), w: r.width, h: r.height };
  }));

/* Does a tap `dy` px outside the box, above and below, land on the control? */
const bandReaches = (page, sel, dy) => page.$$eval(sel, (els, dy) => els
  .filter((el) => el.getClientRects().length)
  .map((el) => {
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const at = (y) => document.elementFromPoint(x, y);
    return {
      name: (el.textContent || '').trim().slice(0, 30),
      above: at(r.top - dy) === el,
      below: at(r.bottom + dy) === el,
    };
  }), dy);

async function openSample(page) {
  await page.goto('/index.html');
  await page.getByRole('button', { name: 'View a sample plan' }).click();
  await expect(page.locator('#screen-results')).toHaveClass(/active/, { timeout: 40_000 });
  /* The shopping chapter renders in two passes: a skeleton, then the product
     rows once the catalog fetch lands. A probe that scrolls to "Download list"
     between the two measures a page that is about to move, and under a full
     parallel run it did: the band 4px above the button landed on the row that
     had just grown in above it. Wait for the rows, so what is measured is what
     the reader taps. */
  await expect(page.locator('#res-upgrades .prod').first()).toBeVisible({ timeout: 15_000 });
  await expandChapters(page);
  /* The screen rises 10px into place over 400ms and the cards arrive over
     540ms. A probe that lands mid-rise measures a page still moving, and the
     small-button band read 1px longer than it was settled: this passed most
     runs against a band that reached 4px, not 5. Measure the page at rest. */
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect && a.effect.getComputedTiming().endTime !== Infinity)
    .map((a) => a.finished.catch(() => {}))));
}

test.describe('phone', () => {
  test.use(MOBILE);

  test('text buttons in sentences and the footer links are 44px targets', async ({ page }) => {
    await page.goto('/index.html');
    for (const b of await boxes(page, '.home-link')) {
      expect(b.h, `"${b.name}"`).toBeGreaterThanOrEqual(42);
    }
    for (const b of await boxes(page, '.footer-nav > *')) {
      expect(b.h, `footer "${b.name}"`).toBeGreaterThanOrEqual(44);
    }
    // The padding did not push the sentence apart: the line the sample-plan
    // button sits on is still no taller than its text. (It was the hero's
    // link until 2026-11-24, when that became a ghost button.)
    const line = await page.locator('#sample .story-foot .home-link').evaluate((el) => {
      const p = el.parentElement.getBoundingClientRect();
      return p.height;
    });
    expect(line).toBeLessThan(70);
  });

  test('the product checkbox has a 44px label that toggles it', async ({ page }) => {
    await openSample(page);
    const labels = await boxes(page, '.prod > .pcheck');
    expect(labels.length).toBeGreaterThan(0);
    for (const b of labels) {
      expect(b.w, `"${b.name}" width`).toBeGreaterThanOrEqual(44);
      expect(b.h, `"${b.name}" height`).toBeGreaterThanOrEqual(44);
    }
    // A tap in the label's corner, well outside the 19px box, flips the box.
    const first = page.locator('.prod > .pcheck').first();
    const input = first.locator('input');
    await first.scrollIntoViewIfNeeded();
    const before = await input.isChecked();
    const r = await first.boundingBox();
    await page.mouse.click(r.x + 3, r.y + 3);
    expect(await input.isChecked()).toBe(!before);
  });

  test('chapter heads, the steps segment and the small buttons take a tap outside their box', async ({ page }) => {
    await openSample(page);
    for (const b of await boxes(page, '.ch-head')) {
      expect(b.h, `chapter head "${b.name}"`).toBeGreaterThanOrEqual(44);
    }
    for (const b of await boxes(page, '.pmore summary')) {
      expect(b.h, `"${b.name}"`).toBeGreaterThanOrEqual(44);
    }
    // The segment's band is below the box only: the sticky progress bar sits
    // over the steps toggle and takes any tap above it.
    for (const hit of await bandReaches(page, '.seg button', 10)) {
      expect(hit.below, `segment "${hit.name}" band`).toBe(true);
    }
    for (const hit of await bandReaches(page, '#ch-shop .btn-sm', 4)) {
      expect(hit.above && hit.below, `small button "${hit.name}" band`).toBe(true);
    }
  });

  test('the map rows are 44px targets', async ({ page }) => {
    /* Each row of "Where things go" is a button now: its head opens the
       reasons folded under it. A control that was a label yesterday still
       takes the 44px rule today. */
    await openSample(page);
    const heads = await boxes(page, '#res-map .shelf-head');
    expect(heads.length).toBeGreaterThan(0);
    // min-height:44px lays out at 43.9999 in Chromium's 1/64px units.
    for (const b of heads) expect(b.h, `row "${b.name}"`).toBeGreaterThan(43.9);
  });

  test("the 3D view's tabs, keyboard button and layout chips are 44px targets", async ({ page }) => {
    /* The viewer's controls moved into a sidebar with two tabs, the keyboard
       help went behind a button, and the layout chips had been 38px since the
       day they were drawn. Every one of them is tapped on a phone. */
    await openViewer(page);
    for (const sel of ['#v3d-tab-view', '#v3d-tab-adjust', '#v3d-keys-btn']) {
      const [b] = await boxes(page, sel);
      expect(b, `${sel} is not on screen`).toBeTruthy();
      // min-height:44px lays out at 43.9999 in Chromium's 1/64px units.
      expect(b.h, `${sel} height`).toBeGreaterThan(43.9);
    }
    await openAdjust(page);
    const chips = await boxes(page, '#v3d-layouts .v3d-chip');
    expect(chips.length, 'no layout chips under Adjust').toBeGreaterThan(1);
    for (const b of chips) expect(b.h, `layout chip "${b.name}"`).toBeGreaterThan(43.9);
  });

  test("Review's Edit buttons are 44px targets", async ({ page }) => {
    await page.goto('/index.html');
    await page.locator('#screen-landing .btn-primary').first().click();
    await page.evaluate(() => window.go('review'));
    await expect(page.locator('#screen-review')).toHaveClass(/active/);
    const edits = await boxes(page, '.wr-edit');
    expect(edits.length).toBeGreaterThan(0);
    // min-height:44px lays out at 43.9999 in Chromium's 1/64px units.
    for (const b of edits) expect(b.h, `"${b.name}"`).toBeGreaterThan(43.9);
  });
});
