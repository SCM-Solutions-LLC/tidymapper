import { test, expect } from './fixtures.mjs';
import { fileURLToPath } from 'node:url';

/* The live run on Saawan's real L-shaped pantry (2026-12-14). The quick read
   saw a pet food bin, cereal boxes and twelve jars, and the wizard still
   started at no pets, left Breakfast unticked, filled no style, and sized the
   room from one shelf board (1'3" deep). This replays that read, mocked, and
   checks what each step now shows a reader. */

const PHOTO = fileURLToPath(new URL('../../assets/photos/ex-cab-before.webp', import.meta.url));

const SCAN = {
  seenSetup: 'lshape', shelfCount: 5, size: { w_in: 72, h_in: 84, d_in: 15 },
  containers: [{ type: 'clear-bin', count: 4 }, { type: 'jar', count: 12 }, { type: 'airtight-container', count: 3 }, { type: 'basket', count: 3 }],
  categories: ['Dry goods & grains', 'Canned goods', 'Snacks', 'Baking', 'Drinks', 'Spices & oils', 'Appliances', 'Bulk & overflow'],
  items: [
    { name: 'Iodized salt', shelf: 2, count: null, flags: [] },
    { name: 'Glass jars of dry goods', shelf: 2, count: 12, flags: ['fragile'] },
    { name: 'Pet food bin', shelf: 4, count: null, flags: ['heavy'] },
    { name: 'Cereal boxes', shelf: 3, count: null, flags: [] },
  ],
};

test('a read like the real pantry fills pets, Breakfast, style and a room-sized depth, and says so', async ({ page }) => {
  await page.route('**/functions/v1/scan-space', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ scan: SCAN, model: 'test', requestId: 't' }),
  }));
  await page.goto('/index.html');
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards .room-card', { hasText: 'Pantry' }).first().click();
  await page.locator('#flow-next').click();
  await page.setInputFiles('#photo-input', PHOTO);
  await expect(page.locator('#photo-detected')).toBeVisible();
  await page.locator('#flow-next').click();                       // → setup
  await page.locator('#flow-next').click();                       // → measure
  await expect(page.locator('#m-num-d')).toHaveValue('5');
  await page.locator('#flow-next').click();                       // → household
  await expect(page.locator('#count-petCount')).toHaveText('1');
  await expect(page.locator('#pets-scan-note')).toContainText('We saw pet food bin in your photos');
  await page.waitForTimeout(700);   // the step fades in
  await page.screenshot({ path: test.info().outputPath('household.png') });
  await page.locator('#flow-next').click();                       // → contents
  await expect(page.locator('#contents-chips').getByRole('button', { name: 'Breakfast', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#contents-chips').getByRole('button', { name: "Kids' snacks", exact: true })).toHaveCount(0);
  await page.locator('#flow-next').click();                       // → goals
  await page.locator('#goal-list .wz-goal').first().click();
  await page.locator('#flow-next').click();                       // → style
  await expect(page.locator('#style-cards .wz-style.sel')).toHaveCount(2);
  await expect(page.locator('#style-scan-note')).toBeVisible();
  await page.waitForTimeout(700);   // the step fades in
  await page.screenshot({ path: test.info().outputPath('style.png') });
  // Tapping a style makes the answer theirs, and the note goes.
  await page.locator('#style-cards .wz-style', { hasText: 'Keep it simple' }).click();
  await expect(page.locator('#style-scan-note')).toBeHidden();
  await page.locator('#flow-next').click();                       // → effort
  await page.locator('#flow-next').click();                       // → shopping
  await page.locator('#flow-next').click();                       // → review
  const review = page.locator('#review-rows');
  await expect(review).toContainText('1 pet (pets from your photos, tap Edit to change)');
  await expect(review).toContainText('Clear containers, Baskets & bins, Keep it simple');
  await expect(review).not.toContainText('1′3″');
  await page.screenshot({ path: test.info().outputPath('review.png'), fullPage: true });
});

test('Start over retires a pending pantry read and allows the same file again', async ({ page })=>{
  // The hidden panel retains the previous read's text. Only the visible
  // result shows that the new scan has returned for this photo.
  const detected=page.locator('#photo-detected:visible');
  let release, count=0;
  const hold=new Promise(resolve=>{ release=resolve; });
  await page.route('**/functions/v1/scan-space', async route=>{
    count++;
    if(count===1) await hold;
    await route.fulfill({json:{scan:SCAN,model:'fixture'}});
  });
  const start=async area=>{
    await page.locator('#screen-landing .btn-primary').first().click();
    await page.locator('#space-cards [data-area="'+area+'"]').click();
    await page.locator('#flow-next').click();
  };
  const restart=async()=>{
    page.once('dialog',d=>d.accept());
    await page.locator('button.restart').click();
  };
  await page.goto('/');
  await start('pantry');
  try{
    await page.setInputFiles('#photo-input',PHOTO);
    await expect.poll(()=>count).toBe(1);
    await restart();
    await start('workbench');
  }finally{ release(); }
  await expect(page.locator('#photo-analyzing')).toBeHidden();
  for(let i=0;i<4;i++) await page.locator('#flow-next').click();
  await expect(page.locator('#screen-contents')).not.toContainText('Cereal boxes');
  const draft=await page.evaluate(()=>JSON.parse(localStorage.getItem('tidymap_draft_v2')));
  expect(draft.answers.dims).toMatchObject({ d_in:24, shelves:null });
  expect(draft.answers.scan).toBeNull();
  await restart();
  await start('pantry');
  await page.setInputFiles('#photo-input',PHOTO);
  await expect(detected).toContainText('Cereal boxes');
  expect(count).toBe(2);
  await restart();
  await start('pantry');
  await expect(page.locator('#photo-detected')).toBeHidden();
  await page.setInputFiles('#photo-input',PHOTO);
  await expect(detected).toContainText('Cereal boxes');
  expect(count).toBe(3);
});
