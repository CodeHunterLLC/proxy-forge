// A tiny static server for working on the static build locally (no dependencies): node serve.mjs [port]. Port 7871 by default, next to the Python app's 7870.
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)));
// The headers Cloudflare will send (from _headers, the "/*" block), so the security policy is tried locally and in the tests too.
const site = {};
try {
  let on = false;
  for (const line of (await readFile(join(root, "_headers"), "utf8")).split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { on = line.trim() === "/*"; continue; }
    const i = line.indexOf(":");
    if (on && i > 0) site[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
} catch { /* no _headers: serve without them */ }
const port = Number(process.argv[2] || process.env.PORT || 7871);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8", ".ico": "image/x-icon" };

createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let file = normalize(join(root, path));
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, "index.html");
    const body = await readFile(file);
    res.writeHead(200, { ...site, "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`Proxy Forge (static) on http://127.0.0.1:${port}`));
