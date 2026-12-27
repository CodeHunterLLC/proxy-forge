// Phase 1, walked end to end the way a visitor uses it: paste a list, watch it load in batches, fix a misspelt name, preview the sheets,
// and download the PDF and the PNG ZIP. Scryfall is the stand-in from scryfall-mock.js.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { PDFDocument } from "../vendor/pdf-lib.esm.min.js";
import { unzipSync } from "../vendor/fflate.esm.js";
import { mockScryfall, TEST_DECK } from "./scryfall-mock.js";

// The test deck without its sideboard: 19 lines, 20 cards (Delver has two faces), 56 printed copies, 20 of them basic lands. The custom Construct token waits for the renderer.
const CARDS = 20, READY = 19, COPIES = 56, BASICS = 20;

async function fresh(page, opts) {
  const log = await mockScryfall(page, opts);
  await page.goto("/index.html");
  await page.evaluate(async () => { localStorage.clear(); await new Promise((r) => { const q = indexedDB.deleteDatabase("proxy-forge"); q.onsuccess = q.onerror = q.onblocked = () => r(); }); });
  await page.reload();
  return log;
}

async function pasteAndLoad(page, text = TEST_DECK) {
  await page.locator("#deck-name").fill("Elf Tribal");
  await page.locator("#deck-text").fill(text);
  await page.locator("#deck-import").click();
}

const ready = (page) => page.locator('#grid .tile[data-status="ready"]');

test("paste a list, cards load in batches of 10 and show as each batch lands", async ({ page }) => {
  await fresh(page, { slowImages: ["Forest", "Treasure"], slowMs: 4000 });              // both are in batch 2
  await page.locator("#deck-text").fill(TEST_DECK);
  await expect(page.locator("#qp-sheets")).toContainText("7");                     // Quick print estimates sheets from the list before anything loads
  await pasteAndLoad(page);
  await expect(page.locator("#v-gallery")).toBeVisible();
  await expect(ready(page).first()).toBeVisible();
  await page.locator('.step[data-view="deck"]').click();
  await expect(page.locator("#load-batches li")).toHaveCount(2);
  await expect(page.locator("#load-batches li").first()).toContainText("Ready");
  await expect(page.locator("#load-batches li").nth(1)).toContainText("Loading");    // batch 2 is still on its way while batch 1 can be looked over
  await expect(page.locator("#load-batches li").nth(1)).toContainText("Ready", { timeout: 30_000 });
  await expect(page.locator("#load-ready")).toHaveText(String(READY));
  await page.locator('.step[data-view="gallery"]').click();
  await expect(page.locator("#grid .tile")).toHaveCount(CARDS);
  await expect(ready(page)).toHaveCount(READY);
  await expect(page.locator('#grid .tile[data-status="later"]')).toContainText("Construct");
  await expect(page.locator("#g-sub")).toContainText(`${CARDS} cards (${COPIES + 1} with copies)`);
  // DFCs are a card per face; split and adventure cards are one card
  for (const n of ["Delver of Secrets", "Insectile Aberration", "Fire // Ice", "Bonecrusher Giant"]) await expect(page.locator("#grid .tile .nm", { hasText: n })).toHaveCount(1);
  // `| art:` and `| stamp:` make the same card two cards; the list's (SET) number is honoured
  await expect(page.locator("#grid .tile .nm", { hasText: "Elvish Archdruid" })).toHaveCount(2);
  await expect(page.locator("#grid .tile", { hasText: "Elvish Mystic" }).locator(".sub")).toContainText("M15 173");
  // tokens print last, and `| token:` picked the right one
  await expect(page.locator("#grid .tile").last()).toContainText("Treasure");
  const elf = await page.evaluate(() => [...window.__pf.deck.cards.values()].find((u) => u.name === "Elf Warrior").card.colors);
  expect(elf).toEqual(["G", "W"]);
});

test("Scryfall calls are spaced 500 ms apart, and a reload uses the browser's cache", async ({ page }) => {
  const log = await fresh(page);
  await pasteAndLoad(page);
  await expect(ready(page)).toHaveCount(READY, { timeout: 30_000 });
  expect(log.length).toBeGreaterThan(3);
  for (let i = 1; i < log.length; i++) expect(log[i].at - log[i - 1].at).toBeGreaterThanOrEqual(450);
  log.length = 0;
  let images = 0;
  page.on("request", (r) => { if (r.url().startsWith("https://cards.scryfall.io/")) images += 1; });
  await page.reload();
  await expect(page.locator("#v-gallery")).toBeVisible();                            // the page comes back on the step it was left on
  await page.locator('.step[data-view="deck"]').click();
  await expect(page.locator("#deck-text")).toHaveValue(TEST_DECK);                   // the list was kept in this browser
  await page.locator("#deck-import").click();
  await expect(ready(page)).toHaveCount(READY, { timeout: 30_000 });
  expect(log.length).toBe(0);
  expect(images).toBe(0);
  await expect(page.locator("#grid .badge.cached").first()).toBeVisible();
});

test("a 429 pauses the queue, says so, and loading carries on", async ({ page }) => {
  await fresh(page, { first429: 1 });
  await page.evaluate(async () => { (await import("/js/scryfall.js")).tuning.lockMs = 1500; });
  await pasteAndLoad(page, "4 Llanowar Elves\n1 Sol Ring");
  await expect(page.locator(".toast", { hasText: "Scryfall asked for a pause" })).toBeVisible();
  await expect(ready(page)).toHaveCount(2, { timeout: 20_000 });
});

test("the live list check underlines unknown names and bad token words, and fixes a misspelling", async ({ page }) => {
  await fresh(page);
  await page.locator("#deck-text").fill("4 Lightnin Bolt\n1 Sol Ring\n3 Beast | token: 4/4 gren\n1 Notacard Atall");
  await expect(page.locator("#deck-marks mark.tok")).toHaveText("gren");               // token words are checked as you type, with no network
  await expect(page.locator("#deck-issues")).toContainText("token words not understood: gren");
  await expect(page.locator("#deck-marks mark.fixed")).toHaveText("Lightnin Bolt", { timeout: 15_000 });
  await expect(page.locator("#deck-marks mark.missing")).toHaveText("Notacard Atall");
  await expect(page.locator("#deck-issues")).toContainText("Notacard Atall is not a card Scryfall knows");
  await page.locator("#deck-issues button", { hasText: "Use Lightning Bolt" }).click();
  await expect(page.locator("#deck-text")).toHaveValue(/^4 Lightning Bolt\n/);
  await expect(page.locator("#deck-marks mark.fixed")).toHaveCount(0);
});

async function pdfOf(download) {
  const doc = await PDFDocument.load(readFileSync(await download.path()));
  return { pages: doc.getPageCount(), size: doc.getPage(0).getSize() };
}

test("Quick print makes a PDF of official scans: Letter and A4, skip basics", async ({ page }) => {
  await fresh(page);
  await pasteAndLoad(page);
  await expect(ready(page)).toHaveCount(READY, { timeout: 30_000 });
  await page.locator('.step[data-view="deck"]').click();
  await expect(page.locator("#qp-skip-t")).toHaveText(`Skip basic lands (${BASICS})`);
  let [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#qp-pdf").click()]);
  expect(dl.suggestedFilename()).toBe("Elf Tribal-letter.pdf");
  let pdf = await pdfOf(dl);
  expect(pdf.pages).toBe(Math.ceil(COPIES / 9));
  expect(pdf.size).toEqual({ width: 612, height: 792 });
  await page.locator("#qp-a4").click();
  await page.locator("#qp-skip").check();
  await expect(page.locator("#qp-sheets")).toContainText(String(Math.ceil((COPIES - BASICS) / 9)));
  [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#qp-pdf").click()]);
  pdf = await pdfOf(dl);
  expect(dl.suggestedFilename()).toBe("Elf Tribal-a4.pdf");
  expect(pdf.pages).toBe(Math.ceil((COPIES - BASICS) / 9));
  expect(pdf.size.width).toBeCloseTo(595.2, 1);
  expect(pdf.size.height).toBeCloseTo(842.0, 0);
});

test("the Print step previews each sheet at actual size with a ruler, then exports the PDF and the PNG ZIP", async ({ page }) => {
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) problems.push(m.text()); });      // Scryfall's own 404s (a token it does not have) are expected
  page.on("response", (r) => { if (r.url().startsWith("http://127.0.0.1") && r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  page.on("pageerror", (e) => problems.push(e.message));
  await fresh(page);
  await pasteAndLoad(page);
  await expect(ready(page)).toHaveCount(READY, { timeout: 30_000 });
  await page.locator('.step[data-view="press"]').click();
  await expect(page.locator("#sheet-title")).toHaveText(`Sheet 1 of ${Math.ceil(COPIES / 9)}`);
  await expect(page.locator("#press-sheets")).toHaveText(String(Math.ceil(COPIES / 9)));
  const svg = page.locator("#sheet svg");
  await expect(svg.locator("image")).toHaveCount(9);
  await expect(svg.locator(".ruler text").first()).toBeVisible();
  expect(await svg.evaluate((s) => s.style.width)).toMatch(/mm$/);                   // drawn at the paper's real size
  await page.locator("#sheet-next").click();
  await expect(page.locator("#sheet-title")).toHaveText(`Sheet 2 of ${Math.ceil(COPIES / 9)}`);
  await page.locator("#sheet-fit").click();
  await expect(page.locator("#sheet")).toHaveClass(/fit/);
  // turning the cards lies them down: the preview follows the same layout as the PDF
  await page.locator("#layout-box summary").click();
  await page.locator("#p-turn").selectOption("always");
  await expect(page.locator("#sheet-kicker")).toContainText("8 a sheet, lying down");
  await page.locator("#p-marks").uncheck();
  await expect(svg.locator(".cuts")).toHaveCount(0);
  let [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#p-pdf").click()]);
  expect((await pdfOf(dl)).pages).toBe(Math.ceil(COPIES / 8));
  [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#p-zip").click()]);
  expect(dl.suggestedFilename()).toBe("Elf Tribal.zip");
  const files = Object.keys(unzipSync(new Uint8Array(readFileSync(await dl.path()))));
  expect(files.length).toBe(COPIES);
  expect(files[0]).toBe("001 Ezuri Renegade Leader.png");
  expect(files).toContain("056 Treasure.png");
  expect(problems, "no script errors or security-policy blocks along the way").toEqual([]);
});

test("the theme switch flips between the dark and light Forge kit and is remembered", async ({ page }) => {
  await fresh(page);
  const ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await ground()).toBe("rgb(21, 23, 26)");
  await page.locator("#theme").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  expect(await ground()).toBe("rgb(244, 241, 234)");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.locator("#theme").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("on a phone the steps are a tab bar at the bottom and the flow still works", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await fresh(page);
  const bar = await page.locator(".rail").boundingBox();
  expect(bar.y + bar.height).toBeGreaterThan(800);
  expect(bar.height).toBeLessThan(120);
  await pasteAndLoad(page, "4 Llanowar Elves\n1 Sol Ring\n10 Forest");
  await expect(ready(page)).toHaveCount(3, { timeout: 20_000 });
  await page.locator('.step[data-view="press"]').tap();
  await expect(page.locator("#sheet")).toHaveClass(/fit/);                            // fit to screen by default on a phone
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#p-pdf").tap()]);
  expect((await pdfOf(dl)).pages).toBe(2);
  await ctx.close();
});
