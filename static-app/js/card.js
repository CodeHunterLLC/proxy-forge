// An official scan as a printable proxy: a port of scans.official (centred on 750x1050 with no resampling, corners squared in the card's own border colour, the small
// "PROXY | not for sale" line in the bottom border) and of export's edge_colour and _bleed (the picture continued past its cut by mirroring its edge).
export const W = 750, H = 1050;
export const MARK = "PROXY  |  not for sale";

export function canvas(w, h) {
  const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  return c;
}
const ctx2d = (c, opts) => c.getContext("2d", opts);

// scans._border_colour: the median of opaque pixels a few px in from each edge.
export function borderColour(data, w, h) {
  const at = (x, y) => { const i = (y * w + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };
  const s = [];
  for (const t of [4, 7]) {
    for (let x = Math.floor(w / 5); x < w - Math.floor(w / 5); x += 9) s.push(at(x, t), at(x, h - 1 - t));
    for (let y = Math.floor(h / 5); y < h - Math.floor(h / 5); y += 9) s.push(at(t, y), at(w - 1 - t, y));
  }
  let ok = s.filter((p) => p[3] > 250);
  if (!ok.length) ok = [[0, 0, 0, 255]];
  return [0, 1, 2].map((i) => ok.map((p) => p[i]).sort((a, b) => a - b)[Math.floor(ok.length / 2)]);
}

export function official(img, mark = true, markFont = "13px Inter, sans-serif") {
  const iw = img.width, ih = img.height;
  const probe = canvas(iw, ih), pc = ctx2d(probe, { willReadFrequently: true });
  pc.drawImage(img, 0, 0);
  const colour = borderColour(pc.getImageData(0, 0, iw, ih).data, iw, ih);
  const out = canvas(W, H), c = ctx2d(out);
  c.fillStyle = `rgb(${colour.join(",")})`;
  c.fillRect(0, 0, W, H);
  let w = iw, hh = ih;
  if (w > W || hh > H) { const k = Math.min(W / w, H / hh); w = Math.round(w * k); hh = Math.round(hh * k); }      // never expected (scans are 745x1040)
  c.drawImage(img, Math.floor((W - w) / 2), Math.floor((H - hh) / 2), w, hh);
  if (mark) {
    const lum = 0.299 * colour[0] + 0.587 * colour[1] + 0.114 * colour[2];
    c.fillStyle = lum < 110 ? "rgba(235,235,235,0.92)" : "rgba(30,30,30,0.92)";
    c.font = markFont;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(MARK, W / 2, H - 10);
  }
  return { canvas: out, border: colour };
}

const EDGE_RING = 6, EDGE_SKIP = 40, EDGE_SPREAD = 10;

// export.edge_colour: the colour of a picture's outermost edge on `side` when it is plain (a solid border), else null.
export function edgeColour(data, w, h, side) {
  const k = EDGE_RING, m = EDGE_SKIP;
  const [x0, y0, x1, y1] = { left: [0, m, k, h - m], right: [w - k, m, w, h - m], top: [m, 0, w - m, k], bottom: [m, h - k, w - m, h] }[side];
  const ch = [[], [], []];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 4; ch[0].push(data[i]); ch[1].push(data[i + 1]); ch[2].push(data[i + 2]); }
  const n = ch[0].length;
  const med = ch.map((v) => v.sort((a, b) => a - b)[Math.floor(n / 2)]);
  const sd = ch.map((v) => { let s = 0, s2 = 0; for (const x of v) { s += x; s2 += x * x; } const mean = s / n; return Math.sqrt(Math.max(s2 / n - mean * mean, 0)); });
  return Math.max(...sd) <= EDGE_SPREAD ? med : null;
}

// export._bleed: the picture with extra image on each side, mirrored from its edge; plain borders are carried on as their colour. Returns [canvas, [left, top]].
export function bleed(pic, [l, t, r, b]) {
  const w = pic.width, hh = pic.height;
  const out = canvas(w + l + r, hh + t + b), c = ctx2d(out);
  const Wd = out.width, Hd = out.height;
  c.drawImage(pic, l, t);
  const mirrorX = (sx, sw, dx) => { c.save(); c.translate(dx + sw, t); c.scale(-1, 1); c.drawImage(pic, sx, 0, sw, hh, 0, 0, sw, hh); c.restore(); };
  if (l) mirrorX(0, l, 0);
  if (r) mirrorX(w - r, r, l + w);
  const snap = (sy, sh) => { const s = canvas(Wd, sh); ctx2d(s).drawImage(out, 0, sy, Wd, sh, 0, 0, Wd, sh); return s; };
  const flipY = (src, dy, sh) => { c.save(); c.translate(0, dy + sh); c.scale(1, -1); c.drawImage(src, 0, 0); c.restore(); };
  if (t) flipY(snap(t, t), 0, t);
  if (b) flipY(snap(t + hh - b, b), t + hh, b);
  if (l || t || r || b) {
    const pc = canvas(w, hh), p2 = ctx2d(pc, { willReadFrequently: true });
    p2.drawImage(pic, 0, 0);
    const data = p2.getImageData(0, 0, w, hh).data;
    const [cl, ct, cr, cb] = [["left", l], ["top", t], ["right", r], ["bottom", b]].map(([s, a]) => (a ? edgeColour(data, w, hh, s) : null));
    const fill = (col, x0, y0, x1, y1) => { if (col && x1 >= x0 && y1 >= y0) { c.fillStyle = `rgb(${col.join(",")})`; c.fillRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1); } };
    fill(cl, 0, t, l - 1, t + hh - 1); fill(cr, l + w, t, Wd - 1, t + hh - 1); fill(ct, l, 0, l + w - 1, t - 1); fill(cb, l, t + hh, l + w - 1, Hd - 1);
    if (cl) fill(ct, 0, 0, l - 1, t - 1);
    if (cr) fill(ct, l + w, 0, Wd - 1, t - 1);
    if (cl) fill(cb, 0, t + hh, l - 1, Hd - 1);
    if (cr) fill(cb, l + w, t + hh, Wd - 1, Hd - 1);
  }
  return [out, [l, t]];
}
