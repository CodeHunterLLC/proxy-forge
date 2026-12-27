// A stand-in for Scryfall's API and image hosts, so the tests walk the real flows offline and the same way every time.
// Cards are synthetic (made-up ids, flat-colour pictures from parity/fixtures); only their names and shapes follow real cards.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FIX = (n) => readFileSync(fileURLToPath(new URL(`../parity/fixtures/${n}`, import.meta.url)));
const PICS = ["card-1.png", "card-2.png", "card-3.png", "scan.png"].map(FIX);
const norm = (s) => s.toLowerCase().replace(/’/g, "'").split(/\s+/).filter(Boolean).join(" ");

let n = 0;
function card(name, extra = {}) {
  n += 1;
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const img = (face = 0) => ({ png: `https://cards.scryfall.io/png/front/t/${id}-${face}.png`, large: `https://cards.scryfall.io/large/front/t/${id}-${face}.jpg`, normal: `https://cards.scryfall.io/normal/front/t/${id}-${face}.jpg` });
  const base = { object: "card", id, oracle_id: `11111111-0000-4000-8000-${String(n).padStart(12, "0")}`, name, layout: "normal", set: "tst", collector_number: String(n), image_status: "highres_scan",
    artist: "Test Artist", colors: [], type_line: "Creature", image_uris: img() };
  const c = { ...base, ...extra };
  if (c.layout === "transform") { delete c.image_uris; c.card_faces = c.card_faces.map((f, i) => ({ ...f, image_uris: img(i) })); }
  return c;
}

export const CARDS = [
  card("Ezuri, Renegade Leader"), card("Llanowar Elves"), card("Elvish Mystic"), card("Elvish Mystic", { set: "m15", collector_number: "173" }), card("Elvish Archdruid"), card("Craterhoof Behemoth"),
  card("Delver of Secrets // Insectile Aberration", { layout: "transform", card_faces: [{ name: "Delver of Secrets" }, { name: "Insectile Aberration" }] }),
  card("Fire // Ice", { layout: "split", card_faces: [{ name: "Fire" }, { name: "Ice" }] }), card("Bonecrusher Giant", { layout: "adventure", card_faces: [{ name: "Bonecrusher Giant" }, { name: "Stomp" }] }),
  card("Sol Ring"), card("Command Tower", { set: "cmm", collector_number: "420" }), card("Lightning Bolt"), card("Forest", { type_line: "Basic Land — Forest" }),
  card("Snow-Covered Forest", { type_line: "Basic Snow Land — Forest" }), card("Thalia's Lieutenant"), card("Negate"), card("Choke"), card("Pithing Needle"), card("Glimpse of Nature"),
  card("Island", { type_line: "Basic Land — Island" }),
];
export const TOKENS = [
  card("Elf Warrior", { layout: "token", type_line: "Token Creature — Elf Warrior", power: "1", toughness: "1", colors: ["G", "W"], oracle_text: "" }),
  card("Elf Warrior", { layout: "token", type_line: "Token Creature — Elf Warrior", power: "1", toughness: "1", colors: ["G"], oracle_text: "" }),
  card("Beast", { layout: "token", type_line: "Token Creature — Beast", power: "4", toughness: "4", colors: ["G"], oracle_text: "Trample" }),
  card("Beast", { layout: "token", type_line: "Token Creature — Beast", power: "3", toughness: "3", colors: ["G"], oracle_text: "" }),
  card("Treasure", { layout: "token", type_line: "Token Artifact — Treasure", colors: [], oracle_text: "{T}, Sacrifice this token: Add one mana of any color." }),
];

function byName(name) {
  const k = norm(name);
  return CARDS.find((c) => c.set === "tst" && (norm(c.name) === k || (c.card_faces || []).some((f) => norm(f.name) === k)));
}
const numOf = (url) => parseInt(url.match(/-(\d{12})-\d\./)?.[1] || "0", 10);
const pictureFor = (url) => PICS[numOf(url) % PICS.length];
const nameFor = (url) => [...CARDS, ...TOKENS].find((c) => c.id.endsWith(String(numOf(url)).padStart(12, "0")))?.name || "";

// Wire the stand-in into a page. Returns a log of API calls ({at, path}) for the rate tests.
// opts.slowImages: card names whose pictures arrive opts.slowMs late (so a test can see batch 1 ready while batch 2 is still loading); opts.first429: answer that many API calls with 429.
export async function mockScryfall(page, opts = {}) {
  const log = [];
  let give429 = opts.first429 || 0;
  await page.route(/^https:\/\/(?!api\.scryfall\.com|cards\.scryfall\.io)/, (r) => r.abort());
  await page.route("https://api.scryfall.com/**", async (route) => {
    const req = route.request(), url = new URL(req.url());
    log.push({ at: Date.now(), path: url.pathname, method: req.method() });
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(body) });
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, accept", "Access-Control-Allow-Methods": "GET, POST" } });
    if (give429 > 0) { give429 -= 1; return json(429, { object: "error", status: 429, details: "Too many requests" }); }
    if (url.pathname === "/cards/collection") {
      const ids = JSON.parse(req.postData()).identifiers;
      const data = [], not_found = [];
      for (const id of ids) {
        const c = id.collector_number ? CARDS.find((x) => x.set === id.set && x.collector_number === id.collector_number) : byName(id.name);
        if (c) data.push(c); else not_found.push(id);
      }
      return json(200, { object: "list", not_found, data });
    }
    if (url.pathname === "/cards/named") {
      const q = norm(url.searchParams.get("fuzzy") || "");
      const c = q === "craterhoof behemth" ? byName("Craterhoof Behemoth") : q === "lightnin bolt" ? byName("Lightning Bolt") : byName(q);
      return c ? json(200, c) : json(404, { object: "error", status: 404, details: "No cards found matching" });
    }
    if (url.pathname === "/cards/search") {
      const m = (url.searchParams.get("q") || "").match(/!"([^"]+)"/);
      const list = m ? TOKENS.filter((t) => norm(t.name) === norm(m[1])) : [];
      return list.length ? json(200, { object: "list", data: list }) : json(404, { object: "error", status: 404 });
    }
    return json(404, { object: "error", status: 404 });
  });
  await page.route("https://cards.scryfall.io/**", async (route) => {
    const url = route.request().url();
    if ((opts.slowImages || []).includes(nameFor(url))) await new Promise((r) => setTimeout(r, opts.slowMs || 2500));
    return route.fulfill({ status: 200, contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: pictureFor(url) });
  });
  return log;
}

export const TEST_DECK = readFileSync(fileURLToPath(new URL("../parity/test-deck.txt", import.meta.url)), "utf8");
