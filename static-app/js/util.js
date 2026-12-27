// Small helpers shared by the page's modules: element lookup and building, toasts, the progress dock, and Python's rounding (the layout maths is a port of export.py and must round the same way).

export const $ = (id) => document.getElementById(id);

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

export function toast(msg, kind = "") {
  const box = $("toasts");
  if (!box) return;
  const t = h("div", { class: "toast " + kind, role: kind === "err" ? "alert" : "status" }, msg);
  box.append(t);
  setTimeout(() => t.remove(), kind === "err" ? 9000 : 4500);
}

// The dock: one long job at a time (a PDF, a ZIP), with a bar and a Cancel button.
let dockCancel = null;
export function dock(msg, frac = null, onCancel = null) {
  const d = $("dock");
  if (!d) return;
  if (msg == null) { d.hidden = true; dockCancel = null; return; }
  d.hidden = false;
  $("dock-msg").textContent = msg;
  $("bar").style.width = frac == null ? "100%" : `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
  $("bar").classList.toggle("busy", frac == null);
  if (onCancel !== null) dockCancel = onCancel;
  $("cancel").hidden = !dockCancel;
}
export function wireDock() {
  $("cancel").onclick = () => { if (dockCancel) dockCancel(); };
}

// Python 3 rounds halves to even (round(2.5) == 2); Math.round does not. export.py's px maths uses round(), so the port does too.
export function pyRound(x) {
  const f = Math.floor(x), diff = x - f;
  if (Math.abs(diff - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}
export const fdiv = (a, b) => Math.floor(a / b);           // Python's // on ints

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function remember(k, v) { try { localStorage.setItem("pf." + k, JSON.stringify(v)); } catch { /* private mode */ } }
export function recall(k, d = null) { try { const v = localStorage.getItem("pf." + k); return v == null ? d : JSON.parse(v); } catch { return d; } }

export function saveBlob(blob, name) {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// engine.render_safe: the card's name as a file name.
export function renderSafe(name) {
  const kept = Array.from(name).filter((c) => /[\p{L}\p{N}]/u.test(c) || " -_'".includes(c)).join("").trim();
  return Array.from(kept).slice(0, 60).join("");
}
