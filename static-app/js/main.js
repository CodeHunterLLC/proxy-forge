// Proxy Forge, the static build: the four steps (Deck, Art, Gallery, Print), the theme, and phase 1's path from a pasted list to a PDF of official scans.
// Everything runs in the visitor's browser; the only calls out are to Scryfall's API and image hosts.
import { $, h, toast, dock, wireDock, remember, recall, saveBlob } from "./util.js";
import { loadDeck, printOrder, deckEntries, BATCH } from "./deckload.js";
import { wireListCheck, paint, learn, schedule } from "./listcheck.js";
import { pdfBytes, zipBytes, printList, layoutFor } from "./sheets.js";
import { sheetSVG } from "./preview.js";
import { isBasicLand } from "./layout.js";
import { events as scryEvents, stats } from "./scryfall.js";
import { persist } from "./cache.js";

const S = { deck: null, loading: false, cancel: false, sheet: 0, run: 0 };
window.__pf = S;                                            // for the tests and the console

// ---- steps and theme
function go(view) {
  for (const v of document.querySelectorAll(".view")) v.hidden = v.id !== "v-" + view;
  for (const b of document.querySelectorAll(".step")) b.classList.toggle("on", b.dataset.view === view);
  for (const b of document.querySelectorAll(".step")) b.setAttribute("aria-current", b.dataset.view === view ? "page" : "false");
  remember("view", view);
  if (view === "gallery") renderGallery();
  if (view === "press") renderPress();
  scrollTo({ top: 0 });
}

function theme(next) {
  const root = document.documentElement;
  if (next) { root.dataset.theme = next; remember("theme", next); }
  const now = root.dataset.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  $("theme").title = now === "dark" ? "Switch to the light look" : "Switch to the dark look";
  document.querySelector('meta[name="theme-color"]').content = now === "dark" ? "#15171A" : "#F4F1EA";
  return now;
}

// ---- the print options (one source for the preview, the PDF and Quick print)
function opts() {
  const num = (id, d) => { const v = parseFloat($(id).value); return Number.isFinite(v) ? v : d; };
  return {
    paper: $("p-paper").value, size: $("p-size").value, turn: $("p-turn").value, margin: num("p-margin", 5), gap: num("p-gap", 0),
    bleed: $("p-bleed-on").checked ? num("p-bleed", 5) : 0, marks: $("p-marks").checked, copies: $("p-copies").checked, skipBasics: $("skip-basics").checked,
  };
}
const cards = () => (S.deck ? printOrder(S.deck) : []);
const readyList = (o = opts()) => printList(cards().filter((u) => u.status === "ready"), o);

// ---- deck step
function ledger() {
  const text = $("deck-text").value, all = deckEntries(text, true), used = deckEntries(text, $("deck-sb").checked);
  const by = (sec) => all.filter((e) => e.section === sec).reduce((n, e) => n + e.qty, 0);
  const rows = [["Main", by("main") + by("commander")], ["Sideboard", by("sideboard")], ["Tokens", by("tokens")]].filter(([, n]) => n);
  const basics = used.filter((e) => isBasicLand(e.name)).reduce((n, e) => n + e.qty, 0);
  $("ledger").replaceChildren(...(rows.length ? rows.map(([k, n]) => h("div", {}, h("span", {}, k), h("b", {}, n))) : [h("span", { class: "mute" }, "Nothing yet.")]),
    ...(basics ? [h("div", { class: "mute" }, h("span", {}, "of them basic lands"), h("b", {}, basics))] : []));
  $("qp-skip-t").textContent = basics ? `Skip basic lands (${basics})` : "Skip basic lands";
  $("cur-deck").textContent = $("deck-name").value;
  quickCount();
}

function renderLoading() {
  const d = S.deck;
  const all = d ? [...d.cards.values()] : [];
  const ready = all.filter((u) => u.status === "ready").length;
  $("load-ready").textContent = ready;
  $("load-of").textContent = `of ${all.length || (d ? d.entries.length : 0)} ready`;
  const bs = d ? d.batches : [];
  $("load-segs").replaceChildren(...bs.map((b) => h("span", { class: b.status, title: `Batch ${b.n}: ${b.status}` })));
  const say = { queued: "Queued", loading: "Loading", ready: "Ready", error: "Failed", cancelled: "Stopped" };
  $("load-batches").replaceChildren(...(bs.length ? bs.map((b, i) => h("li", {}, h("span", {}, `Batch ${b.n} · ${b.entries.length} line${b.entries.length > 1 ? "s" : ""}`),
    h("span", { class: b.status }, b.status === "ready" && i === bs.findIndex((x) => x.status === "ready") && S.loading ? "Ready, look them over now" : say[b.status] + (b.error ? `: ${b.error}` : ""))))
    : [h("li", { class: "mute" }, "Paste a list and press Load cards.")]));
  const cached = bs.reduce((n, b) => n + b.cached, 0) + all.filter((u) => u.scanCached).length;
  $("load-cache").textContent = d ? `${cached ? `${cached} lookups and scans came from your cache. ` : ""}Card data from Scryfall.` : "";
}

let renderQueued = false;
function update() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    renderLoading();
    if (!$("v-gallery").hidden) renderGallery();
    if (!$("v-press").hidden) renderPress();
    quickCount();
    status();
  });
}

// Load the list. With `show`, the Gallery opens as soon as the first batch is ready, so the visitor looks over those cards while the rest load.
async function load(show = false) {
  const text = $("deck-text").value;
  if (!deckEntries(text, $("deck-sb").checked).length) { toast("No card lines in the list yet.", "warn"); return null; }
  if (S.loading) { S.cancel = true; await new Promise((r) => { const t = setInterval(() => { if (!S.loading) { clearInterval(t); r(); } }, 50); }); }
  const run = ++S.run;
  S.loading = true; S.cancel = false;
  $("deck-import").textContent = "Loading…";
  try {
    let shown = !show;
    const onUpdate = (st) => {
      if (run !== S.run) return;
      S.deck = st;
      if (!shown && st.batches.some((b) => b.status === "ready")) { shown = true; go("gallery"); }
      update();
    };
    const state = await loadDeck(text, { includeSideboard: $("deck-sb").checked, hooks: { update: onUpdate, cancelled: () => S.cancel || run !== S.run } });
    if (!shown) go("gallery");
    if (run !== S.run) return null;
    S.deck = state;
    learn(state.lines);
    paint();
    const all = [...state.cards.values()], count = (st) => all.filter((u) => u.status === st).length;
    const bad = count("missing"), later = count("later"), failed = count("error");
    if (state.error) toast(`Some cards did not load: ${state.error}`, "err");
    else if (bad) toast(`${bad} line${bad > 1 ? "s" : ""} did not match a card. They are underlined in the list.`, "warn");
    else toast(`${count("ready")} cards ready.${later ? ` ${later} custom token${later > 1 ? "s wait" : " waits"} for the card renderer.` : ""}${failed ? ` ${failed} scan${failed > 1 ? "s" : ""} did not download.` : ""}`);
    return state;
  } finally {
    if (run === S.run) { S.loading = false; $("deck-import").textContent = "Load cards"; update(); }
  }
}

// ---- gallery
function renderGallery() {
  const all = cards();
  $("empty").hidden = all.length > 0;
  $("g-title").textContent = $("deck-name").value || "Gallery";
  const ready = all.filter((u) => u.status === "ready").length, copies = all.reduce((n, u) => n + u.copies, 0);
  $("g-sub").textContent = all.length ? `${all.length} cards (${copies} with copies) · ${ready} ready${S.loading ? " · loading in batches of " + BATCH : ""}` : "";
  const grid = $("grid"), have = new Map([...grid.children].map((t) => [t.dataset.key, t]));
  const tiles = all.map((u) => {
    const sig = `${u.status}|${u.copies}|${u.thumb ? 1 : 0}`;
    const old = have.get(u.key);
    if (old && old.dataset.sig === sig) return old;
    const badge = u.status === "missing" ? "not found" : u.status === "error" ? "failed" : u.status === "later" ? "later" : u.scanCached ? "cached" : "";
    const t = h("figure", { class: "tile", "data-key": u.key, "data-status": u.status, "data-sig": sig },
      h("div", { class: "pic" }, u.thumb ? h("img", { src: u.thumb, alt: u.name, loading: "lazy" }) : h("div", { class: "wait" }, u.status === "loading" ? "loading" : ""),
        h("span", { class: "qty" }, `${u.copies}×`), badge ? h("span", { class: "badge " + (u.status === "ready" ? "cached" : u.status) }, badge) : null),
      h("figcaption", {}, h("div", { class: "nm" }, u.name), h("div", { class: "sub" }, u.card ? `${(u.set || "").toUpperCase()} ${u.cn || ""}${u.artist ? " · " + u.artist : ""}` : u.note || "Check the spelling in the list")));
    return t;
  });
  grid.replaceChildren(...tiles);
}

// ---- print step
function quickCount() {
  const o = { ...opts(), paper: $("p-paper").value, skipBasics: $("qp-skip").checked };
  let n = 0;
  try { const lay = layoutFor(o); const list = S.deck ? printList(cards().filter((u) => u.status !== "missing" && u.status !== "later"), o) : []; n = Math.ceil(list.length / lay.perPage); } catch { n = 0; }
  if (!S.deck) {                                              // before loading: an estimate from the list itself
    try {
      const lay = layoutFor(o);
      const count = deckEntries($("deck-text").value, $("deck-sb").checked).filter((e) => !(o.skipBasics && isBasicLand(e.name))).reduce((s, e) => s + (o.copies ? e.qty : 1), 0);
      n = Math.ceil(count / lay.perPage);
    } catch { n = 0; }
  }
  $("qp-sheets").firstChild.textContent = String(n);
  $("qp-sheets").lastChild.textContent = n === 1 ? " sheet" : " sheets";
}

function renderPress() {
  const o = opts();
  let lay;
  try { lay = layoutFor(o); } catch (e) { $("press-count").textContent = e.message; $("sheet").replaceChildren(); return; }
  const list = readyList(o);
  const pages = Math.max(1, Math.ceil(list.length / lay.perPage));
  S.sheet = Math.min(S.sheet, pages - 1);
  const slots = Array.from({ length: lay.perPage }, (_, i) => list[S.sheet * lay.perPage + i] || null);
  const actual = $("sheet-fit").getAttribute("aria-pressed") !== "true";
  $("sheet").classList.toggle("fit", !actual);
  $("sheet").replaceChildren(sheetSVG(lay, slots, { paper: o.paper, marks: o.marks, actual }));
  $("sheet-title").textContent = `Sheet ${S.sheet + 1} of ${pages}`;
  $("sheet-kicker").textContent = `${o.paper === "a4" ? "A4" : "US Letter"} · ${actual ? "actual size" : "fit to screen"} · ${lay.perPage} a sheet${lay.turned ? ", lying down" : ""}`;
  $("sheet-prev").disabled = S.sheet === 0;
  $("sheet-next").disabled = S.sheet >= pages - 1;
  $("press-sheets").textContent = list.length ? String(Math.ceil(list.length / lay.perPage)) : "0";
  const waiting = cards().filter((u) => u.status === "loading").length;
  $("press-count").textContent = list.length ? `${Math.ceil(list.length / lay.perPage) === 1 ? "sheet" : "sheets"} · ${list.length} cards${waiting ? ` (${waiting} still loading)` : ""}` : "No cards yet";
  $("sheet-cap").textContent = list.length ? `${o.marks ? "Dashed lines are cuts. " : ""}${o.bleed ? "The PDF also runs each picture past its cut into white space (bleed), not drawn here. " : ""}At 100% zoom the sheet is drawn at its real size: hold a ruler to the screen to check.` : "Load a deck to see its sheets.";
  $("p-pdf").disabled = $("p-zip").disabled = !list.length;
}

async function makePDF(o = opts()) {
  if (!S.deck || S.loading) await (S.loading ? waitLoad() : load());
  const list = readyList(o);
  if (!list.length) { toast("No cards are ready to print yet.", "warn"); return; }
  let stop = false;
  dock("Drawing sheets…", 0, () => { stop = true; });
  try {
    const { bytes, pages } = await pdfBytes(list, { ...o, title: $("deck-name").value }, (d, t) => dock(`Drawing sheet ${d} of ${t}…`, d / t), () => stop);
    saveBlob(new Blob([bytes], { type: "application/pdf" }), `${fileName()}-${o.paper}.pdf`);
    toast(`PDF ready: ${pages} sheet${pages > 1 ? "s" : ""}, ${list.length} cards. Print at 100%.`);
  } catch (e) { if (e.message !== "cancelled") toast(`Could not make the PDF: ${e.message}`, "err"); } finally { dock(null); }
}

async function makeZIP() {
  const list = readyList({ ...opts(), skipBasics: false });          // the ZIP is every picture, as the Python app's export.zip
  if (!list.length) return;
  dock("Packing pictures…", 0);
  try {
    const bytes = await zipBytes(list, (d, t) => dock(`Packing picture ${d} of ${t}…`, d / t));
    saveBlob(new Blob([bytes], { type: "application/zip" }), `${fileName()}.zip`);
  } catch (e) { toast(`Could not make the ZIP: ${e.message}`, "err"); } finally { dock(null); }
}

const fileName = () => ($("deck-name").value || "deck").replace(/[^\p{L}\p{N} _'-]/gu, "").trim() || "deck";
const waitLoad = () => new Promise((r) => { const t = setInterval(() => { if (!S.loading) { clearInterval(t); r(); } }, 100); });

function status() {
  const lock = S.lockedUntil && S.lockedUntil > Date.now();
  $("status").replaceChildren(
    h("span", {}, h("i", { class: "dot" + (lock ? " warn" : "") }), lock ? "Scryfall: pausing 30 s" : "Scryfall"),
    h("span", {}, `${stats.calls} calls · ${stats.cached} cached`),
  );
}

function setPaper(p) {
  $("p-paper").value = p;
  for (const b of document.querySelectorAll(".seg2 button")) b.setAttribute("aria-pressed", String(b.dataset.paper === p));
  remember("paper", p);
  quickCount();
  if (!$("v-press").hidden) renderPress();
}

function wire() {
  for (const b of document.querySelectorAll(".step")) b.onclick = () => go(b.dataset.view);
  $("theme").onclick = () => theme(theme() === "dark" ? "light" : "dark");
  wireDock();
  wireListCheck();
  const save = () => { remember("deck", { name: $("deck-name").value, text: $("deck-text").value, sb: $("deck-sb").checked }); ledger(); };
  $("deck-text").addEventListener("input", save);
  $("deck-name").addEventListener("input", save);
  $("deck-sb").addEventListener("change", save);
  $("deck-import").onclick = () => load(true);
  for (const b of document.querySelectorAll(".seg2 button")) b.onclick = () => setPaper(b.dataset.paper);
  $("p-paper").onchange = () => setPaper($("p-paper").value);
  $("qp-skip").onchange = () => { $("skip-basics").checked = $("qp-skip").checked; quickCount(); };
  $("skip-basics").onchange = () => { $("qp-skip").checked = $("skip-basics").checked; renderPress(); quickCount(); };
  $("qp-pdf").onclick = () => makePDF();
  $("p-pdf").onclick = () => makePDF();
  $("p-zip").onclick = () => makeZIP();
  for (const id of ["p-size", "p-turn", "p-margin", "p-gap", "p-bleed", "p-bleed-on", "p-marks", "p-copies"]) $(id).addEventListener("change", () => { renderPress(); quickCount(); remember("print", printPrefs()); });
  $("sheet-prev").onclick = () => { S.sheet = Math.max(0, S.sheet - 1); renderPress(); };
  $("sheet-next").onclick = () => { S.sheet += 1; renderPress(); };
  $("sheet-fit").onclick = () => { const on = $("sheet-fit").getAttribute("aria-pressed") !== "true"; $("sheet-fit").setAttribute("aria-pressed", String(on)); remember("fit", on); renderPress(); };
  scryEvents.addEventListener("locked", (e) => {
    S.lockedUntil = e.detail.until;
    toast("Scryfall asked for a pause. Loading carries on in 30 seconds.", "warn");
    status();
    setTimeout(status, 30500);
  });
}

const PREF_IDS = ["p-size", "p-turn", "p-margin", "p-gap", "p-bleed", "p-bleed-on", "p-marks", "p-copies"];
function printPrefs() { return Object.fromEntries(PREF_IDS.map((id) => [id, $(id).type === "checkbox" ? $(id).checked : $(id).value])); }
function restore() {
  const d = recall("deck");
  if (d) { $("deck-name").value = d.name ?? "My deck"; $("deck-text").value = d.text ?? ""; $("deck-sb").checked = !!d.sb; }
  const p = recall("print", {});
  for (const [id, v] of Object.entries(p)) if ($(id)) { if ($(id).type === "checkbox") $(id).checked = !!v; else $(id).value = v; }
  setPaper(recall("paper", "letter"));
  const narrow = matchMedia("(max-width: 760px)").matches;
  $("sheet-fit").setAttribute("aria-pressed", String(recall("fit", narrow)));
}

wire();
restore();
theme();
ledger();
paint();
status();
if ($("deck-text").value.trim()) schedule(300);
persist();
go(recall("view", "deck"));
