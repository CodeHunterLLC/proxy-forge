// Print output: a port of export.sheets (fronts-only pages at 300 dpi with cut guides and bleed), export.pdf_bytes and the PNG ZIP.
// Pages are drawn as pictures exactly as the Python app draws them, then put in a PDF at the paper's real size, so the sheets match side by side.
import { PDFDocument } from "../vendor/pdf-lib.esm.min.js";
import { zipSync } from "../vendor/fflate.esm.js";
import { bestLayout, bleedAmounts, cutLines, gridLines, dashes, px, MARK_W, MARK_INK } from "./layout.js";
import { canvas, bleed } from "./card.js";
import { renderSafe } from "./util.js";

// PIL draws an axis-aligned line of width w as a band centred on it: for w=3, one px either side. End points are included.
function band(c, [x0, y0, x1, y1], w, ink) {
  const lo = Math.floor((w - 1) / 2);
  c.fillStyle = ink;
  if (y0 === y1) c.fillRect(Math.min(x0, x1), y0 - lo, Math.abs(x1 - x0) + 1, w);
  else c.fillRect(x0 - lo, Math.min(y0, y1), w, Math.abs(y1 - y0) + 1);
}

export function drawGuides(c, lay, ink = MARK_INK, w = MARK_W) {
  for (const line of [...cutLines(lay), ...gridLines(lay)]) for (const d of dashes(line)) band(c, d, w, ink);
}

// The card picture as placed: resized to the card's px size (and turned 90 degrees anticlockwise when the layout lies cards down), like sheets()'s cache.
export function placed(pic, lay) {
  const [cw, ch] = lay.turned ? [lay.card[1], lay.card[0]] : lay.card;
  const sized = canvas(cw, ch), s = sized.getContext("2d");
  s.imageSmoothingEnabled = true; s.imageSmoothingQuality = "high";
  s.drawImage(pic, 0, 0, cw, ch);
  if (!lay.turned) return sized;
  const out = canvas(ch, cw), c = out.getContext("2d");
  c.translate(0, cw);
  c.rotate(-Math.PI / 2);
  c.drawImage(sized, 0, 0);
  return out;
}

// One sheet. `pics` are the pictures for this page's slots, in order (already `placed`).
export function drawSheet(pics, lay, { marks = true, bleedMm = 0, marginMm = 5 } = {}) {
  const [pw, ph] = lay.page;
  const page = canvas(pw, ph), c = page.getContext("2d");
  c.fillStyle = "#fff";
  c.fillRect(0, 0, pw, ph);
  const bl = px(bleedMm), mg = px(marginMm);
  pics.forEach((pic, n) => {
    const cell = lay.cell(n);
    const amounts = bleedAmounts(lay, cell, bl, mg);
    let img = pic, l = 0, t = 0;
    if (amounts.some(Boolean)) [img, [l, t]] = bleed(pic, amounts);
    c.drawImage(img, cell[0] - l, cell[1] - t);
  });
  if (marks) drawGuides(c, lay);
  return page;
}

export function layoutFor(o) { return bestLayout(o.paper, o.size, o.margin, o.gap, o.turn); }

// The print list: one entry per printed card, in print order. `cards` are the deck's units with their padded pictures; copies and skipBasics as the Print step's boxes say.
export function printList(cards, { copies = true, skipBasics = false } = {}) {
  const out = [];
  for (const u of cards) {
    if (!u.picture) continue;
    if (skipBasics && u.basic) continue;
    for (let i = 0; i < (copies ? u.copies : 1); i++) out.push(u);
  }
  return out;
}

async function toBytes(cv, type, quality) {
  const blob = cv.convertToBlob ? await cv.convertToBlob({ type, quality }) : await new Promise((r) => cv.toBlob(r, type, quality));
  return new Uint8Array(await blob.arrayBuffer());
}

// The PDF: each sheet drawn at 300 dpi and put on a page of the paper's exact size (JPEG at 95%, as Pillow saves it). onPage(done, total) reports progress; cancelled() stops it.
export async function pdfBytes(list, o, onPage = () => {}, cancelled = () => false) {
  const lay = layoutFor(o);
  if (!list.length) throw new Error("no cards to print");
  const cache = new Map();
  const pic = (u) => { if (!cache.has(u.key)) cache.set(u.key, placed(u.picture, lay)); return cache.get(u.key); };
  const doc = await PDFDocument.create();
  doc.setTitle(o.title || "Proxy Forge sheets");
  doc.setProducer("Proxy Forge");
  doc.setCreator("Proxy Forge");
  const total = Math.ceil(list.length / lay.perPage);
  for (let p = 0; p < total; p++) {
    if (cancelled()) throw new Error("cancelled");
    const slots = list.slice(p * lay.perPage, (p + 1) * lay.perPage).map(pic);
    const sheet = drawSheet(slots, lay, { marks: o.marks, bleedMm: o.bleed, marginMm: o.margin });
    const jpg = await doc.embedJpg(await toBytes(sheet, "image/jpeg", 0.95));
    const [wPt, hPt] = lay.page.map((v) => (v * 72) / 300);
    doc.addPage([wPt, hPt]).drawImage(jpg, { x: 0, y: 0, width: wPt, height: hPt });
    onPage(p + 1, total);
    await new Promise((r) => setTimeout(r, 0));
  }
  return { bytes: await doc.save(), pages: total, layout: lay };
}

// The PNG ZIP: "001 Sol Ring.png", stored (PNGs do not compress further), as engine.card_images names them.
export async function zipBytes(list, onFile = () => {}) {
  const files = {}, made = new Map();
  let n = 0;
  for (const u of list) {
    n += 1;
    if (!made.has(u.key)) made.set(u.key, await toBytes(u.picture, "image/png"));
    files[`${String(n).padStart(3, "0")} ${renderSafe(u.name)}.png`] = [made.get(u.key), { level: 0 }];
    onFile(n, list.length);
  }
  return zipSync(files);
}
