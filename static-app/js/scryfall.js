// Scryfall from the visitor's browser. One shared queue spaces calls the way Scryfall asks (search, named and collection 500 ms apart, other API calls 100 ms);
// a 429 stops the queue for 30 s and the call is tried once more after it, never in a loop. The User-Agent is left alone (browsers set it); Accept is sent.
import { getCard, putCard } from "./cache.js";
import { sleep } from "./util.js";

export const API = "https://api.scryfall.com";
export const SEPARATE_FACES = new Set(["transform", "modal_dfc", "double_faced_token", "reversible_card"]);
export const TOKEN_LAYOUTS = new Set(["token", "double_faced_token", "emblem"]);
export const events = new EventTarget();
export const stats = { calls: 0, cached: 0 };
// Scryfall's rules (ms). Tests may shorten lockMs; nothing else changes them.
export const tuning = { slowMs: 500, fastMs: 100, lockMs: 30000 };

let chain = Promise.resolve(), last = 0, lockedUntil = 0;
class RateLimited extends Error {}

function enqueue(fn) {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

async function once(path, { method = "GET", body = null, slow = true } = {}) {
  return enqueue(async () => {
    const lock = lockedUntil - Date.now();
    if (lock > 0) await sleep(lock);
    const wait = (slow ? tuning.slowMs : tuning.fastMs) - (Date.now() - last);
    if (wait > 0) await sleep(wait);
    last = Date.now();
    stats.calls += 1;
    const headers = { Accept: "application/json" };
    if (body) headers["Content-Type"] = "application/json";
    const r = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : null });
    if (r.status === 429) {
      lockedUntil = Date.now() + tuning.lockMs;
      events.dispatchEvent(new CustomEvent("locked", { detail: { until: lockedUntil } }));
      throw new RateLimited("Scryfall asked us to slow down");
    }
    return r;
  });
}

export async function call(path, opts) {
  try { return await once(path, opts); } catch (e) {
    if (!(e instanceof RateLimited)) throw e;
    return once(path, opts);                                   // waits out the 30 s lock first; a second 429 is the caller's error
  }
}

export const norm = (name) => name.toLowerCase().replace(/’/g, "'").split(/\s+/).filter(Boolean).join(" ");

// Same identifiers, same answers: Scryfall's collection reply lists found cards in the identifiers' order and the rest under not_found.
const idKey = (id) => (id.collector_number ? `print:${id.set}/${id.collector_number}`.toLowerCase() : id.set ? `nameset:${norm(id.name)}@${id.set}` : `name:${norm(id.name)}`);
const sameId = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => String(b[k] || "").toLowerCase() === String(v).toLowerCase());

// Look up identifiers, cache first (75 per call). Returns [card or null for each], and how many came from the cache.
export async function collection(ids) {
  const out = new Array(ids.length).fill(null), ask = [];
  let cached = 0;
  for (let i = 0; i < ids.length; i++) {
    const hit = await getCard(idKey(ids[i]));
    if (hit) { out[i] = hit.none ? null : hit; cached += 1; } else ask.push(i);
  }
  stats.cached += cached;
  for (let s = 0; s < ask.length; s += 75) {
    const part = ask.slice(s, s + 75);
    const r = await call("/cards/collection", { method: "POST", body: { identifiers: part.map((i) => ids[i]) } });
    if (!r.ok) throw new Error(`Scryfall answered ${r.status} to a card lookup`);
    const j = await r.json();
    const missing = j.not_found || [];
    let d = 0;
    for (const i of part) {
      if (missing.some((m) => sameId(ids[i], m))) { await putCard(idKey(ids[i]), { none: true }); continue; }      // a miss is remembered too, so a reload asks again only after 24 h
      const card = j.data[d++];
      if (!card) continue;
      out[i] = card;
      await putCard(idKey(ids[i]), card);
      if (!ids[i].collector_number) await putCard(`name:${norm(ids[i].name)}`, card);
    }
  }
  return { cards: out, cached };
}

// One fuzzy lookup (misspelt names), cached either way: {card} or {card: null}.
export async function fuzzy(name) {
  const k = `fuzzy:${norm(name)}`;
  const hit = await getCard(k);
  if (hit) return { card: hit.none ? null : hit, cached: true };
  const r = await call(`/cards/named?fuzzy=${encodeURIComponent(name)}`);
  if (r.status === 404) { await putCard(k, { none: true }); return { card: null, cached: false }; }
  if (!r.ok) throw new Error(`Scryfall answered ${r.status} looking up ${name}`);
  const card = await r.json();
  await putCard(k, card);
  return { card, cached: false };
}

// Every Scryfall token with this exact name, cached.
export async function tokensNamed(name) {
  const k = `tokens:${norm(name)}`;
  const hit = await getCard(k);
  if (hit) return { cards: hit.list, cached: true };
  const q = `!"${name.replace(/"/g, "")}" (t:token or layout:double_faced_token or t:emblem)`;
  const r = await call(`/cards/search?q=${encodeURIComponent(q)}&unique=cards&include_extras=true`);
  let list = [];
  if (r.ok) list = (await r.json()).data || [];
  else if (r.status !== 404) throw new Error(`Scryfall answered ${r.status} looking up the ${name} token`);
  await putCard(k, { list });
  return { cards: list, cached: false };
}

// scryfall.units: one unit per card side. Split, adventure and flip cards are one unit.
export function units(card) {
  const faces = card.card_faces || [];
  const oid = card.oracle_id || card.id;
  if (faces.length && SEPARATE_FACES.has(card.layout)) return faces.map((f, i) => ({ key: `${oid}-${i}`, face: i, faces: faces.length, name: f.name || "" }));
  return [{ key: `${oid}-0`, face: 0, faces: 1, name: card.name || (faces[0] && faces[0].name) || "" }];
}

// scans.image_uris: the images of a card side.
export function imageUris(card, face = 0) {
  const faces = card.card_faces || [];
  const f = faces[Math.min(face, faces.length - 1)];
  if (faces.length && SEPARATE_FACES.has(card.layout) && f && f.image_uris) return f.image_uris;
  return card.image_uris || (faces[0] && faces[0].image_uris) || {};
}
