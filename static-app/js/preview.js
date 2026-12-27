// The sheet preview: one SVG per sheet at the paper's real size, with a ruler on the top and left (inches on Letter, centimetres on A4) and the cut guides
// the PDF will print. Positions come from the same layout as the PDF (layout.js), so the preview never disagrees with the sheet.
import { cutLines, gridLines, PAPER_MM, DPI, MM } from "./layout.js";

const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

// The ruler band, px at 300 dpi (about 6 mm).
const RULER = 72;

export function sheetSVG(lay, slots, { paper = "letter", marks = true, actual = true } = {}) {
  const [pw, ph] = lay.page;
  const [wmm, hmm] = PAPER_MM[paper];
  const svg = el("svg", { viewBox: `${-RULER} ${-RULER} ${pw + RULER} ${ph + RULER}`, class: "sheet-svg", role: "img", "aria-label": `Sheet preview: ${slots.length} of ${lay.perPage} slots filled` });
  const rulerMm = (RULER / DPI) * MM;
  if (actual) { svg.style.width = `${wmm + rulerMm}mm`; svg.style.height = `${hmm + rulerMm}mm`; }
  svg.append(el("rect", { x: 0, y: 0, width: pw, height: ph, class: "paper" }));
  slots.forEach((u, n) => {
    const [x, y] = lay.cell(n), [w, hh] = lay.card;
    if (!u) { svg.append(el("rect", { x, y, width: w, height: hh, class: "slot-empty" })); return; }
    if (!u.thumb) { svg.append(el("rect", { x, y, width: w, height: hh, class: "slot-wait" })); return; }
    const img = el("image", { href: u.thumb, preserveAspectRatio: "none" });
    if (lay.turned) {                                         // the card lies down, turned anticlockwise, as the PDF prints it
      img.setAttribute("width", hh); img.setAttribute("height", w);
      img.setAttribute("transform", `translate(${x} ${y + hh}) rotate(-90)`);
    } else { img.setAttribute("x", x); img.setAttribute("y", y); img.setAttribute("width", w); img.setAttribute("height", hh); }
    img.append(el("title"));
    img.firstChild.textContent = u.name;
    svg.append(img);
  });
  if (marks) {
    const g = el("g", { class: "cuts" });
    for (const [[x0, y0], [x1, y1]] of [...cutLines(lay), ...gridLines(lay)]) g.append(el("line", { x1: x0, y1: y0, x2: x1, y2: y1 }));
    svg.append(g);
  }
  svg.append(ruler(pw, ph, paper));
  return svg;
}

function ruler(pw, ph, paper) {
  const g = el("g", { class: "ruler", "aria-hidden": "true" });
  g.append(el("rect", { x: -RULER, y: -RULER, width: pw + RULER, height: RULER, class: "band" }));
  g.append(el("rect", { x: -RULER, y: 0, width: RULER, height: ph, class: "band" }));
  const inch = paper === "letter";
  const unit = inch ? DPI : DPI / 2.54;                          // px per inch, or per centimetre
  const step = inch ? unit / 4 : unit / 2;                        // quarter inches, half centimetres
  const label = (v) => `${v}${v === 0 ? "" : ""}`;
  for (let i = 0, v = 0; v <= pw + 0.5; i++, v = i * step) {
    const major = i % (inch ? 4 : 2) === 0;
    g.append(el("line", { x1: v, y1: -(major ? 30 : 14), x2: v, y2: 0, class: major ? "major" : "minor" }));
    if (major && v > 0) { const t = el("text", { x: v + 4, y: -38 }); t.textContent = label(Math.round(v / unit)); g.append(t); }
  }
  for (let i = 0, v = 0; v <= ph + 0.5; i++, v = i * step) {
    const major = i % (inch ? 4 : 2) === 0;
    g.append(el("line", { x1: -(major ? 30 : 14), y1: v, x2: 0, y2: v, class: major ? "major" : "minor" }));
    if (major && v > 0) { const t = el("text", { x: -66, y: v + 26 }); t.textContent = label(Math.round(v / unit)); g.append(t); }
  }
  const u = el("text", { x: -66, y: -38, class: "unit" });
  u.textContent = inch ? "in" : "cm";
  g.append(u);
  return g;
}
