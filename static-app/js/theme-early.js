// Runs before first paint (a plain script, not a module), so a light-theme visitor never sees a dark flash.
try { const t = JSON.parse(localStorage.getItem("pf.theme") || "null"); if (t) document.documentElement.dataset.theme = t; } catch (e) { /* storage blocked */ }
