// Reading a deck list: a line-for-line port of proxy_forge/deck.py (the parity harness checks both read the test deck the same way).
// "4 Lightning Bolt", "4x Lightning Bolt (M10) 146", "SB: 2 Negate", section headings, Archidekt's "[Category]" tags, and the line's own extras:
// `| art: words` (to the end of the line), `| stamp: A` and `| token: 1/1 green and white`, in either order.

// Python's \w is Unicode-aware; JS needs \p{L}\p{N}_ with the u flag to match the same names and collector numbers.
const LINE = /^(?:(?<sb>SB:)\s*)?(?:(?<qty>\d+)\s*x?\s+)?(?<name>.+?)\s*(?:\((?<set>[A-Za-z0-9]{2,6})\)\s*(?<num>[\p{L}\p{N}_\-★]+)?)?\s*(?:\*[A-Za-z]+\*)?\s*$/u;
const TAG = /\s*\[([A-Za-z][^\]]*)\]\s*$/;
const ART = /\s*\|\s*art\s*:\s*(.*?)\s*$/i;
const STAMP = /\s*\|\s*stamp\s*:\s*([^|]*?)\s*(?=\||$)/i;
const TOKEN = /\s*\|\s*token\s*:\s*([^|]*?)\s*(?=\||$)/i;
const EXTRA = /\s*\|\s*(?:art|stamp|token)\s*:/i;
export const SECTIONS = {
  deck: "main", main: "main", mainboard: "main", maindeck: "main", commander: "commander", commanders: "commander", companion: "sideboard",
  sideboard: "sideboard", side: "sideboard", maybeboard: "maybe", considering: "maybe", tokens: "tokens",
};

const words = (s) => s.toLowerCase().split(/\s+/).filter(Boolean).join(" ");

// [the line without its extras, art words, stamp, token words, the extras as written]
export function splitExtras(line) {
  const m = EXTRA.exec(line);
  if (!m) return [line, "", "", "", ""];
  const tail = line.slice(m.index);
  let stamp = "", token = "", rest = tail;
  const sm = STAMP.exec(rest);
  if (sm) { stamp = sm[1].trim(); rest = rest.slice(0, sm.index) + rest.slice(sm.index + sm[0].length); }
  const tm = TOKEN.exec(rest);
  if (tm) { token = tm[1].trim(); rest = rest.slice(0, tm.index) + rest.slice(tm.index + tm[0].length); }
  const am = ART.exec(rest);
  return [line.slice(0, m.index).trimEnd(), am ? am[1].trim() : "", stamp, token, tail];
}

const pyStrip = (s) => s.replace(/^\s+|\s+$/g, "");

// Each line read on its own: {kind: "blank"|"comment"|"heading"|"card"|"junk", section, entry?}. The list check uses this to point at a line; parse() folds it into entries.
export function readLines(text) {
  const out = [];
  let section = "main";
  for (const raw of text.split(/\r\n|\r|\n/)) {
    let line = pyStrip(raw).replace(/^\uFEFF+/, "");
    if (!line) { out.push({ kind: "blank", section, raw }); continue; }
    if (line.startsWith("//") || line.startsWith("#")) { out.push({ kind: "comment", section, raw }); continue; }
    const head = pyStrip(line.replace(/:+$/, "")).toLowerCase();
    if (head in SECTIONS && !/^\d/.test(line)) { section = SECTIONS[head]; out.push({ kind: "heading", section, raw }); continue; }
    let art, stamp, token;
    [line, art, stamp, token] = splitExtras(line);
    const tag = TAG.exec(line);
    if (tag) line = line.slice(0, tag.index).trimEnd();
    const m = LINE.exec(line);
    if (!m) { out.push({ kind: "junk", section, raw }); continue; }
    const name = pyStrip(m.groups.name);
    if (!name || name.toLowerCase() in SECTIONS) { out.push({ kind: "junk", section, raw }); continue; }
    let sec = m.groups.sb ? "sideboard" : section;
    const t = tag ? tag[1].toLowerCase() : "";
    if (tag && t.startsWith("commander")) sec = "commander";
    else if (tag && t.startsWith("token")) sec = "tokens";
    else if (tag && (t.startsWith("sideboard") || t.startsWith("maybeboard"))) sec = t.startsWith("side") ? "sideboard" : "maybe";
    const entry = { qty: parseInt(m.groups.qty || "1", 10), name, section: sec, set: (m.groups.set || "").toLowerCase(), number: m.groups.num || "", art, stamp, token };
    out.push({ kind: "card", section, raw, entry });
  }
  return out;
}

// Every card line, merged by (name, section, printing, art words, stamp, token words), in first-seen order: same as deck.parse.
export function parse(text) {
  const out = new Map();
  for (const l of readLines(text)) {
    if (l.kind !== "card") continue;
    const e = l.entry;
    const key = JSON.stringify([e.name.toLowerCase(), e.section, e.set, e.number, words(e.art), e.stamp.toLowerCase(), words(e.token)]);
    if (out.has(key)) out.get(key).qty += e.qty;
    else out.set(key, { ...e });
  }
  return [...out.values()];
}
