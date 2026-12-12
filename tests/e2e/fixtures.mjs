import { test as base } from 'playwright/test';

export * from 'playwright/test';

/* index.html starts the app (js/main.js) after the first contentful paint on
   a plain visit, not as a module script the browser runs before `load`, so
   the hero is not competing with 150KB of modules for bandwidth (see the
   comment above the boot script there). Playwright's navigations resolve on
   `load`, which can now come first, and a spec that called window.go() or
   window.openAuth() straight after page.goto() would race the boot.

   Every navigation therefore also waits for the app's own readiness signal:
   __tidymapReady, which the early-click guard sets false in <head> and
   main.js sets true once every global exists. Pages without the guard
   (privacy.html and the like) leave it undefined and pass at once. A
   navigation asked to resolve at 'commit' is left alone: early-click.spec
   uses that to act before the app is ready, on purpose.

   Patched on Page's prototype, once per worker, so pages a spec opens from
   its own browser.newContext() get it too. */
const NAVIGATIONS = ['goto', 'reload', 'goBack', 'goForward'];

export const test = base.extend({
  appReadyAfterNavigation: [async ({ browser }, use) => {
    const probe = await browser.newPage();
    const proto = Object.getPrototypeOf(probe);
    await probe.close();
    if (!proto.__tmWaitsForApp) {
      proto.__tmWaitsForApp = true;
      for (const name of NAVIGATIONS) {
        const original = proto[name];
        proto[name] = async function (...args) {
          const response = await original.apply(this, args);
          const options = args.find((a) => a && typeof a === 'object');
          if (options?.waitUntil !== 'commit') {
            await this.waitForFunction(() => /** @type {any} */ (window).__tidymapReady !== false);
          }
          return response;
        };
      }
    }
    await use(undefined);
  }, { scope: 'worker', auto: true }],

  /* Since 2026-12-12 adding a photo starts a quick read (scan-space) at once.
     No spec should reach the live function: it costs a model call and spends
     the rate limit. The default answer is a 503, which the app treats like
     being offline (a quiet note, every answer left as it was). A spec that
     wants a scan routes the same URL on its page; page routes win over
     context routes. */
  stubPhotoScan: [async ({ context }, use) => {
    await context.route('**/functions/v1/scan-space', (route) => route.fulfill({
      status: 503, contentType: 'application/json', body: '{"error":"stubbed in tests"}',
    }));
    await use(undefined);
  }, { auto: true }],
});
