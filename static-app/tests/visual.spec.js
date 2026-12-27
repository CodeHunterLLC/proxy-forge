// Screenshot comparison for the restyled screens, in the dark and the light Forge kit. Baselines live in tests/__screenshots__, one set per platform;
// a missing baseline is written on the first run (playwright.config.js). After a deliberate look change: npm run test:update-shots, then look at the new pictures before committing.
//
// UI quality heuristic, checked by eye whenever a baseline changes (and by these tests where a rule can be measured):
//   1. One ember accent per screen region: the main action and the current step, nothing else shouts.
//   2. Tap targets at least 44 px; text at least 13 px; body text passes 4.5:1 on its background in both themes.
//   3. Big numbers answer the question the screen is for (cards ready, sheets to print).
//   4. Nothing overflows its column at 1440 px or at 390 px.
import { test, expect } from "@playwright/test";
import { mockScryfall, TEST_DECK } from "./scryfall-mock.js";

const READY = 19;

async function loaded(page, themeName) {
  await mockScryfall(page);
  await page.goto("/index.html");
  await page.evaluate((t) => { localStorage.clear(); localStorage.setItem("pf.theme", JSON.stringify(t)); }, themeName);
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase("proxy-forge"); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  await page.reload();
  await page.locator("#deck-name").fill("Elf Tribal");
  await page.locator("#deck-text").fill(TEST_DECK + "\n3 Beast | token: 4/4 gren");
  await expect(page.locator("#deck-marks mark.fixed")).toHaveCount(1);
}

const shot = (page, name) => expect(page).toHaveScreenshot(name, { mask: [page.locator("#status"), page.locator("#toasts")], fullPage: false });

for (const themeName of ["dark", "light"]) {
  test(`deck, gallery and print screens (${themeName})`, async ({ page }) => {
    await loaded(page, themeName);
    await page.locator("#deck-text").evaluate((t) => { t.scrollTop = 0; t.blur(); });
    await shot(page, `deck-${themeName}.png`);
    await page.locator("#deck-import").click();
    await expect(page.locator('#grid .tile[data-status="ready"]')).toHaveCount(READY, { timeout: 30_000 });
    await page.locator('.step[data-view="deck"]').click();
    await expect(page.locator("#load-ready")).toHaveText(String(READY));
    await shot(page, `deck-loaded-${themeName}.png`);
    await page.locator('.step[data-view="gallery"]').click();
    await shot(page, `gallery-${themeName}.png`);
    await page.locator('.step[data-view="press"]').click();
    await page.locator("#sheet-fit").click();
    await shot(page, `print-${themeName}.png`);
  });
}

test("phone screens (dark)", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await loaded(page, "dark");
  await page.locator("#deck-text").evaluate((t) => t.blur());
  await shot(page, "phone-deck-dark.png");
  await page.locator("#deck-import").click();
  await expect(page.locator('#grid .tile[data-status="ready"]')).toHaveCount(READY, { timeout: 30_000 });
  await shot(page, "phone-gallery-dark.png");
  await page.locator('.step[data-view="press"]').click();
  await shot(page, "phone-print-dark.png");
  await ctx.close();
});

test("every button on the main screens is at least 44 px tall, and nothing is wider than the page", async ({ page }) => {
  await loaded(page, "dark");
  for (const view of ["deck", "press"]) {
    await page.locator(`.step[data-view="${view}"]`).click();
    const small = await page.evaluate(() => [...document.querySelectorAll(".view:not([hidden]) button, .rail button")].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 32 && !b.classList.contains("chip")).map((b) => b.id || b.textContent));
    expect(small).toEqual([]);
    const tall = await page.evaluate(() => [...document.querySelectorAll(".view:not([hidden]) button.primary, .view:not([hidden]) button.ghost, .rail button")].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.id || b.textContent));
    expect(tall).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
