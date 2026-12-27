// The live list check: as the visitor types, names Scryfall does not know and `| token:` words the reader does not understand are underlined in the list itself
// (a highlight layer behind the textarea), with a "Did you mean" fix for misspelt names. Names are checked a pause after typing stops, in one collection call.
import { readLines } from "./deck.js";
import { parseSpec } from "./tokens.js";
import { collection, fuzzy, norm } from "./scryfall.js";
import { $, h } from "./util.js";

const known = new Map();            // normalised name -> {status: "ok" | "fixed" | "missing", readAs}
let timer = null, running = false, again = false;

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

export function learn(lines) {
  for (const [k, v] of lines) { const name = k.split("|")[0]; if (v.status !== "later" && !known.has(name)) known.set(name, { status: v.status, readAs: v.readAs }); }
}

function issuesOf(text) {
  const out = [];
  readLines(text).forEach((l, i) => {
    if (l.kind !== "card") return;
    const e = l.entry;
    const isTok = e.section === "tokens" || !!e.token;
    const k = known.get(norm(e.name));
    if (!isTok && k && k.status === "missing") out.push({ line: i, kind: "missing", name: e.name, raw: l.raw });
    if (!isTok && k && k.status === "fixed") out.push({ line: i, kind: "fixed", name: e.name, readAs: k.readAs, raw: l.raw });
    if (e.token) { const bad = parseSpec(e.token).unknown; if (bad.length) out.push({ line: i, kind: "token", name: e.name, words: bad, raw: l.raw }); }
  });
  return out;
}

function markLine(raw, issue) {
  if (!issue) return esc(raw);
  if (issue.kind === "token") {
    let html = esc(raw);
    for (const w of issue.words) html = html.replace(new RegExp(`(\\|\\s*token\\s*:[^|]*?)\\b(${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "i"), `$1<mark class="bad tok">$2</mark>`);
    return html;
  }
  const i = raw.indexOf(issue.name);
  if (i < 0) return esc(raw);
  return esc(raw.slice(0, i)) + `<mark class="bad ${issue.kind}">${esc(issue.name)}</mark>` + esc(raw.slice(i + issue.name.length));
}

export function paint() {
  const ta = $("deck-text"), layer = $("deck-marks"), box = $("deck-issues");
  if (!ta || !layer) return;
  const text = ta.value, issues = issuesOf(text), byLine = new Map(issues.map((x) => [x.line, x]));
  layer.innerHTML = text.split(/\r\n|\r|\n/).map((raw, i) => markLine(raw, byLine.get(i))).join("\n") + "\n";
  layer.scrollTop = ta.scrollTop;
  box.replaceChildren(...issues.map((x) => {
    const where = `Line ${x.line + 1}: `;
    if (x.kind === "fixed") return h("li", { class: "fix" }, where, h("b", {}, x.name), ` reads as ${x.readAs}. `, h("button", { type: "button", class: "chip", "data-fix": x.line, onclick: () => fixLine(x) }, `Use ${x.readAs}`));
    if (x.kind === "missing") return h("li", { class: "miss" }, where, h("b", {}, x.name), " is not a card Scryfall knows.");
    return h("li", { class: "tok" }, where, `token words not understood: ${x.words.join(", ")}`);
  }));
  box.hidden = !issues.length;
}

function fixLine(x) {
  const ta = $("deck-text");
  const lines = ta.value.split(/\r\n|\r|\n/);
  lines[x.line] = lines[x.line].replace(x.name, x.readAs);
  ta.value = lines.join("\n");
  known.set(norm(x.readAs), { status: "ok" });
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}

// Check the names not seen yet: one collection call for up to 75 of them, then one fuzzy call per miss (that is where "Did you mean" comes from).
async function check() {
  if (running) { again = true; return; }
  running = true;
  try {
    const seen = new Set(), lines = [];
    for (const l of readLines($("deck-text").value)) {
      if (l.kind !== "card" || l.entry.section === "tokens" || l.entry.token) continue;
      const k = norm(l.entry.name);
      if (known.has(k) || seen.has(k)) continue;
      seen.add(k);
      lines.push(l.entry);
    }
    const todo = lines.slice(0, 75), names = todo.map((e) => e.name);
    if (!names.length) return;
    $("deck-check").textContent = `checking ${names.length} name${names.length > 1 ? "s" : ""}…`;
    // the same identifiers the loader sends, so a check warms the cache for loading (and a reload asks Scryfall nothing)
    const { cards } = await collection(todo.map((e) => (e.set && e.number ? { set: e.set, collector_number: e.number } : { name: e.name })));
    for (let i = 0; i < names.length; i++) {
      if (cards[i] || (todo[i].set && todo[i].number && (await collection([{ name: names[i] }])).cards[0])) { known.set(norm(names[i]), { status: "ok" }); continue; }
      const f = await fuzzy(names[i]);
      known.set(norm(names[i]), f.card ? { status: "fixed", readAs: f.card.name } : { status: "missing" });
      paint();
    }
  } catch (e) {
    $("deck-check").textContent = "could not check the names just now";
    return;
  } finally {
    running = false;
    paint();
    if (again) { again = false; schedule(); }
  }
  $("deck-check").textContent = "";
}

export function schedule(ms = 1200) {
  clearTimeout(timer);
  timer = setTimeout(check, ms);
}

export function wireListCheck() {
  const ta = $("deck-text");
  ta.addEventListener("input", () => { paint(); schedule(); });
  ta.addEventListener("scroll", () => { $("deck-marks").scrollTop = ta.scrollTop; $("deck-marks").scrollLeft = ta.scrollLeft; });
  paint();
}
