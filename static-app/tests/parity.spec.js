// Phase 0's parity gate, automated for what phase 1 ports: the JS modules against the Python app's own answers (parity/reference, written by
// parity/make_reference.py from the real proxy_forge code). Deck reading and layouts must match exactly; pictures must match to within resampling noise.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REF = JSON.parse(readFileSync(fileURLToPath(new URL("../parity/reference/reference.json", import.meta.url)), "utf8"));
const DECK = readFileSync(fileURLToPath(new URL("../parity/test-deck.txt", import.meta.url)), "utf8");

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
  await page.goto("/index.html");
});

test("the deck list reads the same as deck.py", async ({ page }) => {
  const got = await page.evaluate(async (text) => (await import("/js/deck.js")).parse(text), DECK);
  expect(got).toEqual(REF.deck);
});

test("token words read the same as tokens.parse_spec", async ({ page }) => {
  const got = await page.evaluate(async (specs) => { const t = await import("/js/tokens.js"); return Object.fromEntries(specs.map((s) => [s, t.parseSpec(s)])); }, Object.keys(REF.tokens));
  expect(got).toEqual(REF.tokens);
});

test("every print layout, cell and bleed matches export.py", async ({ page }) => {
  const got = await page.evaluate(async (cases) => {
    const L = await import("/js/layout.js");
    return cases.map(({ args }) => {
      try {
        const lay = L.bestLayout(args.paper, args.size, args.margin_mm, args.gap_mm, args.turn);
        const bl = L.px(5.0), mg = L.px(args.margin_mm);
        return { args, layout: lay.toJSON(), cells: Array.from({ length: lay.perPage }, (_, n) => lay.cell(n)), bleed: Array.from({ length: lay.perPage }, (_, n) => L.bleedAmounts(lay, lay.cell(n), bl, mg)) };
      } catch (e) { return { args, error: e.message }; }
    });
  }, REF.layouts);
  expect(got.length).toBe(108);
  expect(got).toEqual(REF.layouts);
  const die = await page.evaluate(async () => { const L = await import("/js/layout.js"); const d = L.dieLayout("letter8"); return { layout: d.toJSON(), cells: Array.from({ length: d.perPage }, (_, n) => d.cell(n)) }; });
  expect(die).toEqual(REF.die);
  const basics = await page.evaluate(async (names) => { const L = await import("/js/layout.js"); return Object.fromEntries(names.map((n) => [n, L.isBasicLand(n)])); }, Object.keys(REF.basics));
  expect(basics).toEqual(REF.basics);
});

// Compare two pictures in the page: share of pixels where any channel differs by more than `tol`, and the mean difference.
async function diff(page, drawn, refUrl, tol = 48) {
  return page.evaluate(async ({ refUrl, tol }) => {
    const ref = await createImageBitmap(await (await fetch(refUrl)).blob());
    const a = window.__drawn;
    if (a.width !== ref.width || a.height !== ref.height) return { size: [a.width, a.height, ref.width, ref.height] };
    const ctx = (c) => c.getContext("2d", { willReadFrequently: true });
    const rc = new OffscreenCanvas(ref.width, ref.height); ctx(rc).drawImage(ref, 0, 0);
    const da = ctx(a).getImageData(0, 0, a.width, a.height).data, db = ctx(rc).getImageData(0, 0, ref.width, ref.height).data;
    let bad = 0, sum = 0;
    for (let i = 0; i < da.length; i += 4) {
      const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
      sum += d; if (d > tol) bad += 1;
    }
    const n = da.length / 4;
    return { bad: bad / n, mean: sum / n };
  }, { refUrl, tol });
}

test("a padded scan matches scans.official", async ({ page }) => {
  const border = await page.evaluate(async () => {
    const C = await import("/js/card.js");
    const bmp = await createImageBitmap(await (await fetch("/parity/fixtures/scan.png")).blob());
    const { canvas, border } = C.official(bmp, false);
    window.__drawn = canvas;
    return border;
  });
  expect(border).toEqual(REF.official_border);
  const d = await diff(page, null, "/parity/reference/official.png", 8);
  expect(d.size).toBeUndefined();
  expect(d.bad).toBeLessThan(0.002);
});

test("plain-edge detection matches export.edge_colour", async ({ page }) => {
  const got = await page.evaluate(async () => {
    const C = await import("/js/card.js");
    const out = {};
    for (const n of [1, 2, 3]) {
      const bmp = await createImageBitmap(await (await fetch(`/parity/fixtures/card-${n}.png`)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext("2d"); x.drawImage(bmp, 0, 0);
      const data = x.getImageData(0, 0, c.width, c.height).data;
      out[`card-${n}`] = Object.fromEntries(["left", "top", "right", "bottom"].map((s) => [s, C.edgeColour(data, c.width, c.height, s)]));
    }
    return out;
  });
  expect(got).toEqual(REF.edge_colours);
});

for (const [name, spec] of Object.entries(REF.sheets)) {
  test(`sheet "${name}" matches export.sheets pixel for pixel (within resampling)`, async ({ page }) => {
    const pages = await page.evaluate(async (a) => {
      const S = await import("/js/sheets.js"), L = await import("/js/layout.js");
      const lay = L.bestLayout(a.paper || "letter", a.size || "mtg", 5.0, a.gap_mm || 0, a.turn || "auto");
      const pics = [];
      for (const n of [1, 2, 3]) pics.push(await createImageBitmap(await (await fetch(`/parity/fixtures/card-${n}.png`)).blob()));
      const placed = pics.map((p) => S.placed(p, lay));
      window.__drawn = S.drawSheet(Array.from({ length: Math.min(9, lay.perPage) }, (_, i) => placed[i % 3]), lay, { marks: a.marks, bleedMm: a.bleed_mm, marginMm: 5.0 });
      return Math.ceil(9 / lay.perPage);
    }, spec.args);
    expect(pages).toBe(spec.pages);
    const d = await diff(page, null, `/parity/reference/${name}.png`);
    expect(d.size).toBeUndefined();
    expect(d.bad, `share of pixels that differ (mean difference ${d.mean.toFixed(2)})`).toBeLessThan(0.0005);
  });
}

test("the PDF's pages are the paper's real size, like Pillow's 300 dpi PDF", async ({ page }) => {
  const sizes = await page.evaluate(async () => {
    const L = await import("/js/layout.js");
    return ["letter", "a4"].map((p) => L.PAPER[p].map((v) => (v * 72) / 300));
  });
  expect(sizes[0]).toEqual(REF.sheets["sheet-letter"].page_pt);
  expect(sizes[1]).toEqual(REF.sheets["sheet-a4-turned"].page_pt);
});
