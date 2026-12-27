// How cards sit on a sheet: a port of best_layout, die_layout, the Layout class and the bleed amounts from proxy_forge/export.py, in px at 300 dpi.
// The parity harness compares every layout here with Python's for the same settings, so the PDF puts cards in the same places.
import { pyRound, fdiv } from "./util.js";

export const DPI = 300;
export const MM = 25.4;
export const PAPER_MM = { letter: [215.9, 279.4], a4: [210.0, 297.0] };
export const CARD_MM = { mtg: [63.0, 88.0], inch: [63.5, 88.9] };
export const px = (mm) => pyRound((mm / MM) * DPI);
export const PAPER = Object.fromEntries(Object.entries(PAPER_MM).map(([k, [w, h]]) => [k, [px(w), px(h)]]));      // letter 2550x3300, a4 2480x3508
export const BASICS = new Set(["plains", "island", "swamp", "mountain", "forest", "wastes"]);
export const BLEED_MM = 5.0;

export function isBasicLand(name) {
  let n = name.toLowerCase();
  if (n.startsWith("snow-covered ")) n = n.slice("snow-covered ".length);
  return BASICS.has(n.trim());
}

export class Layout {
  constructor(page, card, cols, rows, turned, gap, origin, gapY = -1) {
    Object.assign(this, { page, card, cols, rows, turned, gap, origin, gapY });
  }
  get gy() { return this.gapY < 0 ? this.gap : this.gapY; }
  get perPage() { return this.cols * this.rows; }
  cell(n) {
    return [this.origin[0] + (n % this.cols) * (this.card[0] + this.gap), this.origin[1] + fdiv(n, this.cols) * (this.card[1] + this.gy)];
  }
  toJSON() {
    return { page: this.page, card: this.card, cols: this.cols, rows: this.rows, turned: this.turned, gap: this.gap, origin: this.origin, gap_y: this.gapY, per_page: this.perPage };
  }
}

// The steel-rule die: 8 cards lying down, 2 x 4, on US Letter (measured from a test cut; see export.py). Printing with it is phase 4; the layout is here so it can be checked now.
export const DIES = { letter8: { paper: "letter", cols: 2, rows: 4, card_mm: [88.9, 63.5], pitch_mm: [96.31, 66.41], label: "Die press, 8 per US Letter sheet" } };

export function dieLayout(die, paper = "letter") {
  const spec = DIES[die];
  if (!spec) throw new Error(`unknown die ${die}`);
  if (paper !== spec.paper) throw new Error(`the ${spec.label} die is made for ${spec.paper.toUpperCase()} paper`);
  const [pw, ph] = PAPER[paper];
  const [cw, ch] = spec.card_mm.map(px);
  const [qx, qy] = spec.pitch_mm.map(px);
  const { cols, rows } = spec;
  const gx = qx - cw, gy = qy - ch;
  const ox = fdiv(pw - (cols * cw + (cols - 1) * gx), 2), oy = fdiv(ph - (rows * ch + (rows - 1) * gy), 2);
  return new Layout([pw, ph], [cw, ch], cols, rows, true, gx, [ox, oy], gy);
}

// The arrangement with the most cards per page inside the printer-safe margin; turn is auto | never | always.
export function bestLayout(paper = "letter", size = "mtg", marginMm = 5.0, gapMm = 0.0, turn = "auto", die = "") {
  if (die) return dieLayout(die, paper);
  const [pw, ph] = PAPER[paper] || PAPER.letter;
  const [cw, ch] = (CARD_MM[size] || CARD_MM.mtg).map(px);
  const m = px(marginMm), gap = px(gapMm);
  let best = null;
  for (const turned of turn === "auto" ? [false, true] : [turn === "always"]) {
    const [w, hgt] = turned ? [ch, cw] : [cw, ch];
    const cols = fdiv(pw - 2 * m + gap, w + gap), rows = fdiv(ph - 2 * m + gap, hgt + gap);
    if (cols < 1 || rows < 1) continue;
    if (best === null || cols * rows > best[0] * best[1]) best = [cols, rows, turned, w, hgt];
  }
  if (best === null) throw new Error("a card does not fit on the page inside that margin");
  const [cols, rows, turned, w, hgt] = best;
  const ox = fdiv(pw - (cols * w + (cols - 1) * gap), 2), oy = fdiv(ph - (rows * hgt + (rows - 1) * gap), 2);
  return new Layout([pw, ph], [w, hgt], cols, rows, turned, gap, [ox, oy]);
}

export function pagesNeeded(count, lay) { return Math.ceil(count / lay.perPage); }

// How far a picture runs past its cut on each side (left, top, right, bottom): export._bleed_amounts.
export function bleedAmounts(lay, cell, bleedPx, marginPx = 0) {
  const [x, y] = cell, [w, hh] = lay.card, [ox, oy] = lay.origin, [pw, ph] = lay.page;
  const bw = lay.cols * w + (lay.cols - 1) * lay.gap, bh = lay.rows * hh + (lay.rows - 1) * lay.gy;
  const tol = 2;
  const side = (outer, room, gap) => (outer ? Math.min(bleedPx, Math.max(room, 0)) : Math.min(bleedPx, fdiv(gap + 1, 2)));
  return [
    side(Math.abs(x - ox) <= tol, x - marginPx, lay.gap),
    side(Math.abs(y - oy) <= tol, y - marginPx, lay.gy),
    side(Math.abs(x + w - (ox + bw)) <= tol, pw - (x + w) - marginPx, lay.gap),
    side(Math.abs(y + hh - (oy + bh)) <= tol, ph - (y + hh) - marginPx, lay.gy),
  ];
}

// Room between the card block and the printer's limit (left, top, right, bottom), px.
export function blockRoom(lay, marginPx) {
  const [pw, ph] = lay.page, [w, hh] = lay.card, [ox, oy] = lay.origin;
  const bw = lay.cols * w + (lay.cols - 1) * lay.gap, bh = lay.rows * hh + (lay.rows - 1) * lay.gy;
  return [Math.max(ox - marginPx, 0), Math.max(oy - marginPx, 0), Math.max(pw - (ox + bw) - marginPx, 0), Math.max(ph - (oy + bh) - marginPx, 0)];
}

// Cut-guide geometry (export._cut_marks and _grid_guides), as dashed segments [[x0, y0], [x1, y1]] drawn from the first point.
export const DASH = 20, GAP = 12, MARK_W = 3, MARK_INK = "#6b6b6b";

export function cutLines(lay) {
  const [pw, ph] = lay.page, [ox, oy] = lay.origin, [cw, ch] = lay.card, g = lay.gap, gy = lay.gy;
  const right = ox + lay.cols * cw + (lay.cols - 1) * g, bottom = oy + lay.rows * ch + (lay.rows - 1) * gy;
  const xs = [...new Set(Array.from({ length: lay.cols }, (_, i) => [ox + i * (cw + g), ox + i * (cw + g) + cw]).flat())].sort((a, b) => a - b);
  const ys = [...new Set(Array.from({ length: lay.rows }, (_, j) => [oy + j * (ch + gy), oy + j * (ch + gy) + ch]).flat())].sort((a, b) => a - b);
  const off = px(0.7), out = [];
  for (const x of xs) {
    if (oy - off > 4) out.push([[x, oy - off], [x, 0]]);
    if (bottom + off < ph - 4) out.push([[x, bottom + off], [x, ph - 1]]);
  }
  for (const y of ys) {
    if (ox - off > 4) out.push([[ox - off, y], [0, y]]);
    if (right + off < pw - 4) out.push([[right + off, y], [pw - 1, y]]);
  }
  return out;
}

export function gridLines(lay) {
  const [ox, oy] = lay.origin, [cw, ch] = lay.card;
  const bw = lay.cols * cw + (lay.cols - 1) * lay.gap, bh = lay.rows * ch + (lay.rows - 1) * lay.gy;
  const half = fdiv(MARK_W, 2);
  const centres = (start, size, n, g) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const lo = start + i * (size + g), hi = lo + size;
      if (g <= 0) { if (i > 0) out.push(lo); continue; }
      if (g < 3 * MARK_W) { if (i < n - 1) out.push(hi + fdiv(g, 2)); continue; }
      if (i > 0) out.push(lo - 1 - half);
      if (i < n - 1) out.push(hi + half);
    }
    return out;
  };
  const out = [];
  for (const x of centres(ox, cw, lay.cols, lay.gap)) out.push([[x, oy], [x, oy + bh]]);
  for (const y of centres(oy, ch, lay.rows, lay.gy)) out.push([[ox, y], [ox + bw, y]]);
  return out;
}

// The dashes of one guide: export._dashed, as [x0, y0, x1, y1] runs (inclusive end points, like PIL's line).
export function dashes([[x0, y0], [x1, y1]]) {
  const length = Math.abs(x1 - x0) + Math.abs(y1 - y0);
  const dx = x1 === x0 ? 0 : x1 > x0 ? 1 : -1, dy = y1 === y0 ? 0 : y1 > y0 ? 1 : -1;
  const out = [];
  for (let t = 0; t < length; t += DASH + GAP) {
    const e = Math.min(t + DASH, length);
    out.push([x0 + dx * t, y0 + dy * t, x0 + dx * e, y0 + dy * e]);
  }
  return out;
}
