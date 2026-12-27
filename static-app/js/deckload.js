// Loading a deck: the list is read (deck.js), then its lines go to Scryfall in batches of about 10. Each batch shows as soon as it lands (cards, scans, padded pictures),
// so the visitor can look over the first cards while the rest load. Mirrors the parts of engine._import that phase 1 needs: merged units, DFC faces, tokens last.
import { parse } from "./deck.js";
import { parseSpec, matcher } from "./tokens.js";
import { collection, fuzzy, tokensNamed, units, imageUris, norm, TOKEN_LAYOUTS } from "./scryfall.js";
import { getScan, putScan } from "./cache.js";
import { official } from "./card.js";
import { isBasicLand } from "./layout.js";

export const BATCH = 10;
const SKIP_SECTIONS = new Set(["maybe"]);

async function sha1hex(s) {
  const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// engine._art_key: the same card with other `| art:` words or another `| stamp:` is another card.
export async function artKey(key, art, mark = "") {
  const stamp = (await sha1hex(art.toLowerCase().split(/\s+/).filter(Boolean).join(" ") + "|" + mark.trim().toLowerCase())).slice(0, 6);
  const i = key.lastIndexOf("-");
  return i >= 0 ? `${key.slice(0, i)}~${stamp}-${key.slice(i + 1)}` : `${key}~${stamp}`;
}

export function deckEntries(text, includeSideboard) {
  return parse(text).filter((e) => !SKIP_SECTIONS.has(e.section) && (includeSideboard || e.section !== "sideboard"));
}

// The image of a card side, from the visitor's cache or Scryfall's image host (not rate limited): the 745x1040 png, else large/normal.
async function scanBitmap(card, face) {
  const uris = imageUris(card, face);
  const url = uris.png || uris.large || uris.normal;
  if (!url) throw new Error("Scryfall has no image for this card");
  const q = card.image_status === "highres_scan" ? "hi" : "lo";
  const key = `${card.id}-${face}-${q}`;
  let blob = await getScan(key), cached = !!blob;
  if (!blob) {
    const r = await fetch(url, { mode: "cors", credentials: "omit" });
    if (!r.ok) throw new Error(`image host answered ${r.status}`);
    blob = await r.blob();
    await putScan(key, blob);
  }
  return { bitmap: await createImageBitmap(blob), cached };
}

async function pmap(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

// Load a deck. `hooks.update()` is called whenever something visible changed; `hooks.cancelled()` stops between batches.
// Returns the deck state: {entries, cards (Map key -> unit, in list order), lines (normalised line name -> what it was read as), batches}.
export async function loadDeck(text, { includeSideboard = false, hooks = {} } = {}) {
  const update = hooks.update || (() => {}), cancelled = hooks.cancelled || (() => false);
  const entries = deckEntries(text, includeSideboard);
  const state = { entries, cards: new Map(), lines: new Map(), batches: [], cached: 0, error: "" };
  for (let s = 0; s < entries.length; s += BATCH) state.batches.push({ n: state.batches.length + 1, entries: entries.slice(s, s + BATCH), status: "queued", cached: 0 });
  update(state);
  for (const b of state.batches) {
    if (cancelled()) { b.status = "cancelled"; continue; }
    b.status = "loading";
    update(state);
    try {
      await loadBatch(state, b, update);
      b.status = "ready";
    } catch (e) {
      b.status = "error";
      b.error = e.message;
      state.error = e.message;
    }
    update(state);
  }
  return state;
}

async function findToken(name, spec) {
  const { cards, cached } = await tokensNamed(name);
  const ok = spec ? matcher(spec) : () => true;
  return { card: cards.find(ok) || null, cached, any: cards.length > 0 };
}

async function loadBatch(state, b, update) {
  const plain = b.entries.filter((e) => e.section !== "tokens" && !e.token);
  const ids = plain.map((e) => (e.set && e.number ? { set: e.set, collector_number: e.number } : { name: e.name }));
  const { cards, cached } = await collection(ids);
  b.cached += cached;
  const found = new Map();
  for (let i = 0; i < plain.length; i++) {
    let card = cards[i];
    if (!card && ids[i].collector_number) card = (await collection([{ name: plain[i].name }])).cards[0];      // the printing the list names is not on Scryfall: the card's default printing
    found.set(plain[i], card);
  }
  for (const e of b.entries) {
    const ln = norm(e.name);
    const isTokLine = e.section === "tokens" || !!e.token;
    const spec = e.token ? parseSpec(e.token) : null;
    let card = isTokLine ? null : found.get(e);
    let isTok = isTokLine, readAs = null, note = "";
    if (isTokLine) {
      const t = await findToken(e.name, spec);
      card = t.card;
      if (t.cached) b.cached += 1;
      if (!card && (t.any || (spec && spec.custom))) note = "custom token: drawn by the card renderer (coming next)";
    } else if (!card) {
      const f = await fuzzy(e.name);
      if (f.cached) b.cached += 1;
      if (f.card && TOKEN_LAYOUTS.has(f.card.layout)) { const t = await findToken(e.name); card = t.card || f.card; isTok = true; }
      else if (f.card) { card = f.card; if (norm(card.name) !== ln && !(card.card_faces || []).some((x) => norm(x.name) === ln)) readAs = card.name; }
      else { const t = await findToken(e.name); card = t.card; isTok = !!card; }
    } else if (TOKEN_LAYOUTS.has(card.layout)) isTok = true;
    state.lines.set(ln + "|" + (e.token || ""), { status: card ? (readAs ? "fixed" : "ok") : note ? "later" : "missing", readAs, unknown: spec ? spec.unknown : [] });
    if (!card) {
      const key = `missing:${ln}:${e.section}`;
      const had = state.cards.get(key);
      if (had) had.copies += e.qty;
      else state.cards.set(key, { key, name: e.name, copies: e.qty, section: e.section, isToken: isTokLine, status: note ? "later" : "missing", note, picture: null });
      continue;
    }
    for (let u of units(card)) {
      if (e.art || e.stamp) u = { ...u, key: await artKey(u.key, e.art, e.stamp) };
      const had = state.cards.get(u.key);
      if (had) { had.copies += e.qty; continue; }
      state.cards.set(u.key, {
        ...u, card, copies: e.qty, section: e.section, isToken: isTok, basic: isBasicLand(u.name), status: "loading", picture: null, thumb: "",
        set: card.set, cn: card.collector_number, artist: card.artist || "", readAs, stamp: e.stamp, art: e.art,
      });
    }
  }
  update(state);
  const todo = [...state.cards.values()].filter((u) => u.status === "loading");
  await pmap(todo, 4, async (u) => {
    try {
      const { bitmap, cached } = await scanBitmap(u.card, u.face);
      if (cached) u.scanCached = true;
      u.picture = official(bitmap).canvas;
      bitmap.close && bitmap.close();
      u.thumb = await thumbURL(u.picture);
      u.status = "ready";
    } catch (e) {
      u.status = "error";
      u.note = e.message;
    }
    update(state);
  });
}

async function thumbURL(pic) {
  const w = 300, hh = 420;
  const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, hh) : Object.assign(document.createElement("canvas"), { width: w, height: hh });
  const x = c.getContext("2d");
  x.imageSmoothingQuality = "high";
  x.drawImage(pic, 0, 0, w, hh);
  const blob = c.convertToBlob ? await c.convertToBlob({ type: "image/jpeg", quality: 0.85 }) : await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
  return URL.createObjectURL(blob);
}

// The deck's units in print order: cards first, then tokens (engine._import puts tokens last, together).
export function printOrder(state) {
  const all = [...state.cards.values()];
  return [...all.filter((u) => !u.isToken), ...all.filter((u) => u.isToken)];
}
