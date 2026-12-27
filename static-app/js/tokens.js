// Which token a `| token:` line means: a port of parse_spec, colors_of and matcher from proxy_forge/tokens.py.
// `8x Elf Warrior | token: 1/1 green and white`, `3x Beast | token: 4/4 green with trample`, `1x Construct | token: 0/0 artifact custom`.

const COLORS = { white: "W", blue: "U", black: "B", red: "R", green: "G" };
const ORDER = "WUBRG";
const TYPE_WORDS = ["legendary", "artifact", "enchantment", "snow"];
const SIZE = /(?<![\p{L}\p{N}_/])(\d+|\*|x)\s*\/\s*(\d+|\*|x)(?![\p{L}\p{N}_/])/iu;
const WITH = /\b(?:with|that has|that have|having)\b\s*(.*)$/is;
export const KEYWORDS = ["flying", "first strike", "double strike", "deathtouch", "haste", "hexproof", "indestructible", "lifelink", "menace", "reach", "trample", "vigilance", "defender", "flash", "ward",
  "shroud", "fear", "intimidate", "skulk", "infect", "wither", "persist", "undying", "changeling", "prowess"];

const norm = (s) => (s || "").toLowerCase().split(/\s+/).filter(Boolean).join(" ");

export function colorsOf(words) {
  const low = words.toLowerCase();
  let found = new Set(Object.entries(COLORS).filter(([w]) => new RegExp(`\\b${w}\\b`).test(low)).map(([, c]) => c));
  if (/\bcolou?rless\b/.test(low)) return [];
  if (!found.size) {
    const m = /(?<![A-Za-z])([WUBRG]{1,5})(?![A-Za-z])/.exec(words);
    if (m) found = new Set(m[1]);
  }
  return found.size ? [...ORDER].filter((c) => found.has(c)) : null;
}

export function parseSpec(spec) {
  let text = (spec || "").trim();
  const out = { power: null, toughness: null, colors: null, types: [], abilities: "", custom: false, unknown: [] };
  const m = WITH.exec(text);
  if (m) { out.abilities = m[1].trim().replace(/\.+$/, ""); text = text.slice(0, m.index); }
  const sm = SIZE.exec(text);
  if (sm) { out.power = sm[1].toUpperCase(); out.toughness = sm[2].toUpperCase(); text = text.slice(0, sm.index) + " " + text.slice(sm.index + sm[0].length); }
  out.colors = colorsOf(text);
  let rest = text.replace(/\b(?:colou?rless|white|blue|black|red|green|and|or|a|an|the|token|creature)\b/gi, " ");
  if (out.colors) rest = rest.replace(/(?<![A-Za-z])[WUBRG]{1,5}(?![A-Za-z])/g, " ");
  const bare = [...KEYWORDS].sort((a, b) => b.length - a.length).filter((k) => new RegExp(`\\b${k}\\b`, "i").test(rest));
  for (const k of bare) rest = rest.replace(new RegExp(`\\b${k}\\b`, "gi"), " ");
  if (bare.length) out.abilities = [...bare, ...(out.abilities ? [out.abilities] : [])].join(", ");
  for (const w of rest.match(/[A-Za-z*'-]+/g) || []) {
    const lw = w.toLowerCase();
    if (TYPE_WORDS.includes(lw)) out.types.push(lw);
    else if (lw === "custom") out.custom = true;
    else out.unknown.push(w);
  }
  return out;
}

export function abilitiesOf(text) {
  const t = (text || "").trim();
  if (!t) return [];
  if (/[":.]/.test(t)) return [t.replace(/^["']+|["']+$/g, "")];
  return t.split(/,|\band\b|&/).map((p) => p.trim()).filter(Boolean);
}

// Does this Scryfall card have everything the spec asked for?
export function matcher(spec) {
  const want = abilitiesOf(spec.abilities || "");
  return (card) => {
    const face = (card.card_faces || [card])[0];
    const p = face.power ?? card.power, t = face.toughness ?? card.toughness;
    if (spec.power != null && (String(p).toUpperCase() !== spec.power || String(t).toUpperCase() !== spec.toughness)) return false;
    if (spec.colors != null && [...(card.colors || face.colors || [])].sort().join() !== [...spec.colors].sort().join()) return false;
    const tl = norm(face.type_line || card.type_line);
    if ((spec.types || []).some((w) => !tl.includes(w))) return false;
    const oracle = norm(face.oracle_text || card.oracle_text || "");
    return want.every((a) => oracle.includes(norm(a)));
  };
}
