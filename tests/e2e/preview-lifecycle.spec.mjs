import { test, expect } from './fixtures.mjs';
import { fakeSession, REF } from './helpers.mjs';

const preview = page => page.getByRole('button', { name: 'View a sample plan' }).click();
const next = page => page.locator('#flow-next').click();
const home = page => page.locator('.brand').click();
const draft = page => page.evaluate(() => JSON.parse(localStorage.getItem('tidymap_draft_v2')));
const start = async (page, area) => {
  await page.locator('#screen-landing .btn-primary').first().click();
  await page.locator('#space-cards [data-area="'+area+'"]').click();
  await next(page);
};

for (const [screen, label, destination] of [
  ['save', 'Start over', 'landing'],
  ['save', 'Start another space', 'space'],
  ['done', 'Organize another space', 'space'],
]) {
  test(label+' from a sample leaves the personal draft intact', async ({ page })=>{
    await page.goto('/');
    await start(page, 'workbench');
    await home(page);
    const {answers}=await draft(page);
    await preview(page);
    await expect(page.locator('#screen-results')).toBeVisible();
    await page.evaluate(id=>window.go(id),screen);
    page.once('dialog', dialog=>dialog.accept());
    await page.getByRole('button', {name:label, exact:true}).click();
    await expect(page.locator('#screen-'+destination)).toBeVisible();
    expect(await page.evaluate(()=>history.state.sampleSteps)).toBeUndefined();
    expect((await draft(page)).answers).toEqual(answers);
    await page.reload();
    expect((await draft(page)).answers.space).toBe('workbench');
  });
}

test('a fresh pantry resumes at Household with the typed width after a sample', async ({ page }) => {
  await page.goto('/');
  await preview(page);
  await expect(page.locator('#screen-results')).toBeVisible();
  await home(page);
  await start(page, 'pantry');
  await next(page);
  await next(page);
  await page.locator('#m-num-w').fill('8');
  await next(page);
  expect(await page.evaluate(() => history.state.sampleSteps)).toBeUndefined();
  await page.reload();
  await expect(page.locator('#screen-household')).toBeVisible();
  expect((await draft(page)).answers.dims.w_in).toBe(96);
  expect((await draft(page)).planReady).toBe(false);
});

test('3D sample preserves a personal plan and its checklist on exit and reload', async ({ page }) => {
  await page.goto('/');
  await start(page, 'workbench');
  for(let i=0; i<10; i++) await next(page);
  await expect(page.locator('#screen-results')).toBeVisible({ timeout: 20000 });
  await page.locator('#task-0 .mark').click();
  await home(page);
  const saved = await draft(page);
  await page.getByRole('button', {name: 'Try it in 3D'}).click();
  await expect(page.locator('#screen-viewer3d')).toBeVisible();
  await page.locator('.viewer3d-only').click();
  await expect(page.locator('#res-byline')).toContainText('Sample plan');
  await page.locator('#task-1 .mark').click();
  expect(await draft(page)).toEqual(saved);
  await home(page);
  await page.goBack();
  await expect(page.locator('#res-title')).toContainText('workbench');
  await expect(page.locator('#task-0')).toHaveClass(/done/);
  await home(page);
  await preview(page);
  await expect(page.locator('#res-byline')).toContainText('Sample plan');
  await page.reload();
  await expect(page.locator('#res-title')).toContainText('workbench');
  await expect(page.locator('#task-0')).toHaveClass(/done/);
});

test('a signed-in draft keeps its row when opening and reloading a preview', async ({ page }) => {
  const id='12345678-1111-4111-8111-000000000001';
  let row=null, inserts=0;
  await page.addInitScript(([key,value])=>localStorage.setItem(key,JSON.stringify(value)),
    ['sb-'+REF+'-auth-token',fakeSession()]);
  await page.route('**/'+REF+'.supabase.co/**', async route=>{
    const request=route.request();
    const url=new URL(request.url());
    if(url.pathname==='/auth/v1/user') return route.fulfill({json:fakeSession().user});
    if(url.pathname==='/rest/v1/spaces'){
      if(request.method()==='POST'){
        inserts++;
        row={...request.postDataJSON(),id};
        return route.fulfill({status:201,json:{id}});
      }
      if(request.method()==='PATCH') return route.fulfill({json:[{id}]});
      if(url.searchParams.has('id')) return route.fulfill({json:row});
    }
    return route.fulfill({json:[]});
  });
  await page.goto('/');
  await expect(page.locator('#acct-btn')).toBeVisible();
  await start(page, 'workbench');
  for(let i=0; i<10; i++) await next(page);
  await expect(page.locator('#screen-results')).toBeVisible({ timeout: 20000 });
  await expect.poll(async()=> (await draft(page)).spaceId).toBe(id);
  await home(page);
  await preview(page);
  await expect(page.locator('#res-byline')).toContainText('Sample plan');
  expect((await draft(page)).spaceId).toBe(id);
  await page.reload();
  await expect(page.locator('#res-title')).toContainText('workbench');
  expect(inserts).toBe(1);
});

test('a slow preview cannot interrupt a wizard opened while it loads', async ({ page })=>{
  let release;
  const hold = new Promise(resolve => { release=resolve; });
  await page.route('**/js/demo-scenarios.js', async route=>{
    await hold;
    await route.continue();
  });
  await page.goto('/');
  try{
    await preview(page);
    await expect(page.locator('#sample-status')).toContainText('Loading');
    await page.locator('#screen-landing .btn-primary').first().click();
  }finally{ release(); }
  await expect(page.locator('#sample-status')).toHaveCount(0);
  await expect(page.locator('#screen-space')).toBeVisible();
  expect((await draft(page)).planReady).toBe(false);
});

test('a failed sample download leaves answers alone and a second tap retries', async ({ page })=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/js/demo-scenarios.js', route=>route.abort(), { times:1 });
  await page.goto('/');
  await start(page, 'workbench');
  await home(page);
  const saved = await draft(page);
  await preview(page);
  await expect(page.locator('#sample-status button')).toBeVisible();
  expect(await draft(page)).toEqual(saved);
  await preview(page);
  await expect(page.locator('#screen-results')).toBeVisible();
  expect(await draft(page)).toEqual(saved);
  await home(page);
  await start(page, 'workbench');
  for(let i=0; i<10; i++) await next(page);
  await expect(page.locator('#screen-results')).toBeVisible({timeout:20000});
  expect((await draft(page)).planMeta.source).toBe('demo');
  await expect(page.locator('#res-title')).toContainText('workbench');
  expect(errors).toEqual([]);
});
