/* Ossa web app: play the world, or watch an agent explore it (live or replayed).
   Runs on streetai.org (engine in the browser via Pyodide) and offline via `ossa web`
   (engine on the local machine). Configure with window.OSSA_CONFIG before loading. */
(() => {
"use strict";
const CFG = Object.assign({
  pyBase: "ossa/", replayBase: "replays/", runsApi: "/api/ossa/runs",
  pyodideUrl: "https://cdn.jsdelivr.net/pyodide/v0.27.2/full/", liveSite: "https://streetai.org", paperUrl: "https://streetai.org/iterative_learning",
}, window.OSSA_CONFIG || {});
const APP = document.getElementById("ossa-app");
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
const toTop = () => window.scrollTo({ top: 0, left: 0, behavior: "instant" });
const PY_FILES = ["__init__", "world", "engine", "env", "keys", "score", "webui"];
const PLACES = { plain: { x: 120, y: 24, i: "🌾" }, ridge: { x: 36, y: 34, i: "⛰️" }, forest: { x: 108, y: 88, i: "🌲" },
  shore: { x: 172, y: 68, i: "🌊" }, cave: { x: 30, y: 98, i: "🕳️" } };
const EDGES = [["plain", "ridge"], ["plain", "forest"], ["plain", "shore"], ["ridge", "cave"], ["forest", "cave"], ["forest", "shore"]];
const ENERGY = { "exhausted, barely able to move": [8, "#ef4444"], "very tired and hungry": [28, "#f97316"], "a little tired": [52, "#f59e0b"],
  "well": [76, "#2dd4bf"], "strong and full of energy": [100, "#22c55e"] };
const EXPERIMENTS = new Set(["strike", "press", "touch", "grind", "put", "knock", "examine", "eat", "plant", "sprinkle", "dip", "dissolve", "wait"]);
const REPLAYS = [
  { id: "B2", title: "Iteration protocol v2", sub: "Predicts every action and records every result. Followed up 79% of its surprises." },
  { id: "B", title: "Iteration protocol v1", sub: "Predicts every action and records surprises. Stopped keeping notes on day 9." },
  { id: "A", title: "Control", sub: "Told only to explore, with no method." },
];
const COLOURS = { "ash-white": "#d6d3cd", "moss-green": "#5f7f3a", "blue-grey": "#64748b", ochre: "#c4892f", slate: "#56606b",
  amber: "#d99a2b", rust: "#a4472a", violet: "#7c5cbf", sand: "#cdb68a", charcoal: "#3a3a3f", copper: "#b87333", milky: "#e7e2d8",
  umber: "#6f4a2f", bone: "#e3dccb", olive: "#6b6b2e", plum: "#6d3b5d", grey: "#8a8f96", red: "#a3412f", pale: "#ddd6c8", black: "#26262b" };

const I_HELP = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
const I_MENU = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>`;
const I_PLAY = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3z"/></svg>`;
const I_EYE = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ======================= engine =======================
const Engine = {
  kind: null, mod: null,
  async init(status) {
    try {
      const r = await fetch("/api/ping", { cache: "no-store" });
      if (r.ok && (await r.json()).mode === "local") { this.kind = "local"; return; }
    } catch (e) { /* not local */ }
    status("Preparing the world engine (the same Python code the AI agents use)...");
    if (!window.loadPyodide) await new Promise((ok, bad) => {
      const s = document.createElement("script"); s.src = CFG.pyodideUrl + "pyodide.js"; s.onload = ok; s.onerror = bad; document.head.appendChild(s);
    });
    const py = await window.loadPyodide({ indexURL: CFG.pyodideUrl });
    py.FS.mkdirTree("/home/pyodide/ossa");
    for (const f of PY_FILES) py.FS.writeFile(`/home/pyodide/ossa/${f}.py`, await (await fetch(`${CFG.pyBase}${f}.py`)).text());
    this.mod = py.pyimport("ossa.webui"); this.kind = "pyodide";
  },
  async call(fn, ...args) {
    if (this.kind === "local") {
      const r = await fetch("/api/engine/" + fn, { method: "POST", body: JSON.stringify(args) });
      const t = await r.text(); if (!r.ok) throw new Error(JSON.parse(t).error || t); return JSON.parse(t);
    }
    return JSON.parse(this.mod[fn](...args));
  },
};

// ======================= helpers =======================
function colourOf(desc) {
  const d = (desc || "").toLowerCase();
  for (const k of Object.keys(COLOURS)) if (d.includes(k)) return COLOURS[k];
  return d.includes("crystal") ? "#9ccfd8" : "#8a8f96";
}
const rock = (desc, cls) => `<span class="rock ${cls || ""}" style="--c:${colourOf(desc)}"></span>`;
function icon(it) {
  if (it.kind === "food") return "🍃"; if (it.kind === "seed") return "🌱";
  if (it.kind === "powder") return `<span class="dust" style="--c:${colourOf(it.desc)}"></span>`;
  if (it.label.includes("(broken piece)")) return rock(it.desc, "piece");
  if (it.label.includes("(pressed lump)")) return rock(it.desc, "lump");
  return rock(it.desc);
}
function cleanText(t) {
  t = (t || "").split("\n\n=== PREDICTION QUIZ")[0].split("\n\nDay ")[0];
  const out = [];
  for (const [i, l] of t.split("\n").entries()) { if (i > 0 && /^Day \d+, hour/.test(l)) break; out.push(l); }
  return out.join("\n").replace(/^\[Action \d+ \| [^\]]+\]\n?/, "").trim();
}
function headerOf(t) { const m = (t || "").match(/^\[Action (\d+) \| ([^\]]+)\]/); return m ? `Action ${m[1]} · ${m[2].replace(/;.*/, "")}` : ""; }
function md(t) {
  const out = []; let table = null;
  for (const line of t.split("\n")) {
    if (line.startsWith("|")) {
      const cells = line.split("|").slice(1, -1).map(c => c.trim());
      if (cells.every(c => /^-+$/.test(c))) continue;
      if (!table) table = [`<table><thead><tr>${cells.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>`];
      else table.push(`<tr>${cells.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`);
      continue;
    }
    if (table) { out.push(table.join("") + "</tbody></table>"); table = null; }
    if (line.startsWith("# ")) out.push(`<h3 style="margin:0 0 10px">${esc(line.slice(2))}</h3>`);
    else if (line.startsWith("## ")) out.push(`<h4 style="margin:16px 0 6px">${esc(line.slice(3))}</h4>`);
    else if (line.trim()) out.push(`<p>${esc(line)}</p>`);
  }
  if (table) out.push(table.join("") + "</tbody></table>");
  return out.join("");
}
function closeMenus() { $$(".o-menu").forEach(m => m.remove()); }
function menuAt(x, y, html, bind) {
  closeMenus();
  const m = document.createElement("div"); m.className = "o-menu"; m.innerHTML = html; document.body.appendChild(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + "px"; m.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + "px";
  $$("button.mi", m).forEach(b => b.onclick = e => { e.stopPropagation(); m.remove(); bind(b.dataset.v); });
  return m;
}
document.addEventListener("click", e => { if (!e.target.closest(".o-menu")) closeMenus(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeMenus(); Play.cancelTarget && Play.cancelTarget(); } });
function toast(kicker, title) {
  const t = document.createElement("div"); t.className = "o-toast"; t.innerHTML = `<div class="k">${esc(kicker)}</div><b>${esc(title)}</b>`;
  document.body.appendChild(t); setTimeout(() => t.remove(), 4200);
}
function modal(html, cls) {
  const bg = document.createElement("div"); bg.className = "o-modal-bg";
  bg.innerHTML = `<div class="o-modal ${cls || ""}"><button class="close" aria-label="Close">✕</button>${html}</div>`;
  document.body.appendChild(bg);
  const close = () => bg.remove();
  $(".close", bg).onclick = close; bg.addEventListener("click", e => { if (e.target === bg) close(); });
  return { bg, close };
}

// ======================= stage =======================
function landSVG(place) {
  const r = (n, a, b) => Array.from({ length: n }, (_, i) => a + ((i * 9301 + 49297) % 233280) / 233280 * (b - a));
  if (place === "plain") {
    const reeds = r(70, 0, 1000).map((x, i) => `<line x1="${x}" y1="560" x2="${x + (i % 2 ? 6 : -6)}" y2="${470 - (i * 37 % 60)}" stroke="#a3a35a" stroke-width="2" opacity=".55"/>`).join("");
    return `<svg viewBox="0 0 1000 560" preserveAspectRatio="none"><path d="M0 330 Q250 290 500 320 T1000 300 V560 H0Z" fill="#4b4a24"/><path d="M0 370 Q300 340 600 365 T1000 350 V560 H0Z" fill="#3a3a1c"/>${reeds}</svg>`;
  }
  if (place === "ridge") return `<svg viewBox="0 0 1000 560" preserveAspectRatio="none"><path d="M0 330 L120 200 L210 290 L340 150 L470 280 L600 180 L720 300 L860 170 L1000 290 V560 H0Z" fill="#3b3a40"/><path d="M0 380 L160 300 L300 360 L480 290 L640 370 L820 300 L1000 360 V560 H0Z" fill="#2a292e"/><path d="M340 150 L380 190 L320 185Z M860 170 L900 215 L835 205Z" fill="#6b6870"/></svg>`;
  if (place === "forest") {
    const trees = r(16, 0, 1000).map((x, i) => { const h = 150 + (i * 53 % 110), y = 340 - (i % 3) * 18; return `<path d="M${x} ${y - h} L${x + 46} ${y} L${x - 46} ${y}Z" fill="${["#14532d", "#166534", "#0f3d22"][i % 3]}"/>`; }).join("");
    return `<svg viewBox="0 0 1000 560" preserveAspectRatio="none"><rect width="1000" height="560" fill="#0b1f12" opacity=".55"/>${trees}<path d="M0 340 Q500 320 1000 345 V560 H0Z" fill="#1a2b17"/></svg>`;
  }
  if (place === "shore") return `<svg viewBox="0 0 1000 560" preserveAspectRatio="none"><path d="M0 300 Q500 280 1000 305 V560 H0Z" fill="#7a6a49"/><path d="M0 340 Q500 325 1000 345 V560 H0Z" fill="#8c7b55"/></svg>`;
  const glints = r(14, 0, 1000).map((x, i) => `<path d="M${x} ${520 - (i * 41 % 140)} l6 -18 l6 18z" fill="#5eead4" opacity=".18"/>`).join("");
  return `<svg viewBox="0 0 1000 560" preserveAspectRatio="none"><rect width="1000" height="560" fill="#0b0b0e"/><path d="M0 0 H1000 V150 Q820 220 640 170 T260 190 T0 150Z" fill="#17161b"/><path d="M0 360 Q500 330 1000 365 V560 H0Z" fill="#141317"/>${glints}</svg>`;
}

function skyBg(s) {
  const h = s.hour + s.minute / 60;
  if (s.night) return "linear-gradient(180deg,#020617,#0b1024 70%,#111827)";
  if (h < 8) return "linear-gradient(180deg,#1e3a8a,#c2410c 75%,#fdba74)";
  if (h < 16) return "linear-gradient(180deg,#0c4a6e,#0e7490 65%,#5eead4)";
  return "linear-gradient(180deg,#312e81,#9a3412 70%,#fb923c)";
}

function renderStage(root, s, opts) {
  const cave = s.place === "cave";
  const W = root.clientWidth || 900, hh = s.hour + s.minute / 60;
  const frac = Math.max(0, Math.min(1, s.night ? ((hh + 6) % 24) / 12 : (hh - 6) / 12));
  const bx = 30 + frac * (W - 120), by = 120 - Math.sin(Math.PI * frac) * 90;
  const bodyStyle = `left:${bx}px;top:${by}px;opacity:${cave ? 0 : s.overcast ? .2 : 1}`;
  root.innerHTML = `
    <div class="o-sky" style="background:${cave ? "#08080a" : skyBg(s)}"><div class="stars" style="opacity:${s.night && !cave ? 1 : 0}"></div>
      ${s.night ? `<div class="o-moon" style="${bodyStyle}"></div>` : `<div class="o-sun" style="${bodyStyle}"></div>`}<div class="clouds" style="opacity:${s.overcast && !cave ? .93 : 0}"></div></div>
    <div class="o-land">${landSVG(s.place)}</div>
    <div class="o-night" style="opacity:${s.night && !cave ? 1 : 0}"></div>
    <div class="o-cavelight" style="opacity:${s.reveal ? 1 : 0}"></div>
    <div class="o-hud"><div class="o-clock">Day ${s.day}, ${String(s.hour).padStart(2, "0")}:${String(s.minute).padStart(2, "0")}
        <small>${esc((s.time.match(/\(([^)]+)\)/) || [])[1] || "")}${s.overcast ? " · overcast" : ""} · ${s.days} day${s.days === 1 ? "" : "s"} in total</small>
        <div class="o-daybar"><i style="width:${Math.min(100, ((s.day - 1) * 24 + s.hour) / (s.days * 24) * 100)}%"></i></div></div>
      <div class="o-place"><b>${PLACES[s.place].i} ${esc(s.place)}</b><div>${esc(s.desc)}</div></div></div>
    <div class="o-map"><svg viewBox="0 0 200 122"></svg></div>
    ${s.dark && s.natural.length ? `<div class="o-darknote">Too dark to see well. You can still find things by touch.</div>` : ""}
    ${s.reveal ? `<div class="o-hiddennote">Your light reveals veins of ${esc(s.hidden_desc)} in the walls.</div>` : ""}
    ${s.creatures ? `<div class="o-creatures">Small creatures are crowding around some of your things.</div>` : ""}
    <div class="o-pools"></div>
    <div class="o-ground" data-drop="ground"></div>`;
  // map
  const svg = $(".o-map svg", root);
  let m = EDGES.map(([a, b]) => `<line class="edge" x1="${PLACES[a].x}" y1="${PLACES[a].y}" x2="${PLACES[b].x}" y2="${PLACES[b].y}"/>`).join("");
  for (const [n, p] of Object.entries(PLACES)) {
    const here = n === s.place, adj = s.adjacent.includes(n), known = s.visited.includes(n) || adj;
    m += `<g class="node ${here ? "here" : ""} ${adj && opts.interactive ? "adj" : ""} ${known ? "" : "unknown"}" data-p="${n}">${here ? `<circle class="ring" cx="${p.x}" cy="${p.y}" r="13"/>` : ""}<circle class="base" cx="${p.x}" cy="${p.y}" r="13"/><text class="e" x="${p.x}" y="${p.y + 5}">${p.i}</text><text x="${p.x}" y="${p.y + 23}">${known ? n : "?"}</text></g>`;
  }
  svg.innerHTML = m;
  if (opts.interactive) $$(".node.adj", svg).forEach(g => { g.onclick = () => opts.onWalk(g.dataset.p); g.title = `Walk to the ${g.dataset.p} (about 2 hours)`; });
  // pools
  const pools = $(".o-pools", root);
  for (const p of s.pools) {
    const d = document.createElement("div");
    d.className = `o-pool ${p.cls ? `c-${p.cls} l${p.level}` : ""}`; d.dataset.drop = "pool"; d.dataset.pool = p.id;
    d.title = "A pool. Drag something into it to dip it, or a powder to dissolve it.";
    d.innerHTML = `<b>Pool ${p.id}</b>${esc(p.state)}${p.tinted ? " · tinted" : ""}` +
      (p.inside.length ? `<div class="in">${p.inside.map(x => `<span data-take="${x.id}" title="Take it out">#${x.id} ${esc(x.label)}</span>`).join(", ")}</div>` : "");
    if (opts.interactive) $$("[data-take]", d).forEach(sp => sp.onclick = () => opts.onAct(`take #${sp.dataset.take}`));
    pools.appendChild(d);
  }
  // natural materials and things on the ground
  const g = $(".o-ground", root);
  for (const n of s.natural) {
    const d = document.createElement("div"); d.className = "o-nat " + n.type;
    if (n.type === "stone") {
      d.innerHTML = `<div class="pile">${rock(n.desc, "pile1")}${rock(n.desc, "pile2")}${rock(n.desc, "pile3")}</div><div class="nm">${esc(n.name)}</div><div class="ft">${esc(n.feel || "")}</div>`;
      d.title = `${n.desc}. Click or drag to your hands to pick one up.`;
      if (opts.interactive) { d.onclick = () => opts.onAct(`take ${n.name}`); natDrag(d, `take ${n.name}`); }
    } else {
      const st = n.feel || ""; const cls = st.includes("wilted") ? "wilted" : st.includes("lush") ? "lush" : "";
      d.innerHTML = `<div class="pile"><span class="o-plant ${cls}">${s.place === "cave" ? "🍄" : s.place === "forest" ? "🫐" : s.place === "ridge" ? "🌵" : "🌾"}</span></div><div class="nm">${esc(n.name)}</div><div class="ft">${esc(st)}</div>`;
      d.title = `${n.desc}. Click to pick some or gather seeds.`;
      if (opts.interactive) { d.onclick = e => opts.onPlant(n, e); natDrag(d, `pick ${n.name}`); }
    }
    g.appendChild(d);
  }
  for (const it of s.ground) g.appendChild(itemEl(it, opts, "ground"));
}

function natDrag(d, cmd) {
  d.draggable = true;
  d.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", cmd); e.dataTransfer.effectAllowed = "move"; Play.dragging = { nat: cmd }; });
  d.addEventListener("dragend", () => { Play.dragging = null; $$(".droptarget").forEach(x => x.classList.remove("droptarget")); });
}
function itemEl(it, opts, where) {
  const d = document.createElement("div");
  d.className = `o-item fx-${it.cls} l${it.level}` + (opts.selected === it.id ? " sel" : "") + (opts.targetMode && opts.targetMode !== it.id ? " target" : "");
  d.dataset.id = it.id; d.dataset.where = where;
  d.innerHTML = `<span class="ico">${icon(it)}</span><div class="lb"><span class="id">#${it.id}</span> ${esc(it.label)}</div><div class="st">${esc(it.word)}</div>${it.group ? `<div class="tg">touching others</div>` : ""}`;
  d.title = `#${it.id} ${it.label}: ${it.word}.` + (opts.interactive ? " Click for actions, or drag onto something." : "");
  if (opts.interactive) {
    d.draggable = true;
    d.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", it.id); e.dataTransfer.effectAllowed = "move"; Play.dragging = it; });
    d.addEventListener("dragend", () => { Play.dragging = null; $$(".droptarget").forEach(x => x.classList.remove("droptarget")); });
    d.onclick = e => { e.stopPropagation(); opts.onItem(it, e, where); };
  }
  return d;
}

function renderTray(root, s, opts) {
  const [pct, col] = ENERGY[s.stamina] || [50, "#f59e0b"];
  root.innerHTML = `
    <div class="o-body" data-drop="body" title="Your body. Drag food here to eat it."><div class="ring" style="background:conic-gradient(${col} ${pct}%, #26262b 0)"><span style="background:#141416;border-radius:50%;width:44px;height:44px;display:grid;place-items:center">🙂</span></div>
      <div class="w">You feel<br>${esc(s.stamina)}</div></div>
    <div class="o-hands" data-drop="hands"><div class="o-label">${opts.agent ? "The agent is carrying" : "Your hands"} · ${s.carrying.length} of 6</div><div class="o-slots"></div></div>
    ${opts.interactive ? `<div class="o-wait"><div class="o-label">Wait</div><div class="chips">${[1, 2, 3, 6, 9, 12].map(h => `<button data-h="${h}">${h} h</button>`).join("")}</div></div>` : "<div></div>"}`;
  const slots = $(".o-slots", root);
  for (let i = 0; i < 6; i++) {
    const it = s.carrying[i];
    if (it) slots.appendChild(itemEl(it, opts, "hands")); else { const e = document.createElement("div"); e.className = "o-slot"; slots.appendChild(e); }
  }
  if (opts.interactive) $$(".o-wait button", root).forEach(b => b.onclick = () => opts.onAct(`wait ${b.dataset.h}`));
}

// ======================= home =======================
const Home = {
  worldChoice: "random", days: 3,
  show() {
    stopWatch();
    APP.innerHTML = `<div class="o-home">
      <div class="o-home-grid">
        <div class="o-card o-card-play">
          <div class="o-card-head"><span class="o-card-ico">${I_PLAY}</span><div><div class="o-kicker">Play</div><h2>Explore a world yourself</h2></div></div>
          <p>Every world follows the same kinds of laws, but the details are hidden and different in each one.</p>
          <div class="o-field"><div class="o-label">World</div>
            <div class="o-row" id="o-worlds"><button class="o-pill on" data-w="random">A new world</button><button class="o-pill" data-w="0">The original, from the paper</button><input id="o-wnum" type="number" min="0" placeholder="World #"></div></div>
          <div class="o-field"><div class="o-label">Length</div>
            <div class="o-row" id="o-days">${[1, 3, 7, 14].map(d => `<button class="o-pill ${d === 3 ? "on" : ""}" data-d="${d}">${d} day${d > 1 ? "s" : ""}</button>`).join("")}<input id="o-dnum" type="number" min="1" max="60" placeholder="Custom days"></div>
            <div class="o-muted" style="margin-top:8px">The AI agents in the paper had 14 days.</div></div>
          <div class="o-actions"><button class="o-btn primary" id="o-start" disabled>Enter the world</button><button class="o-btn ghost" id="o-help1">${I_HELP} How to play</button></div>
          <div class="o-status" id="o-status"><span class="dot"></span>Loading...</div>
        </div>
        <div class="o-card o-card-watch">
          <div class="o-card-head"><span class="o-card-ico">${I_EYE}</span><div><div class="o-kicker">Watch</div><h2>Watch an AI agent explore</h2></div></div>
          <p>See an agent predict, act and take notes in the same visual world. These are the real runs from the paper.</p>
          <div class="o-replays" id="o-replays">${REPLAYS.map(r => `<div class="o-replay" data-r="${r.id}"><span class="o-ri">▶</span><div><b>${esc(r.title)}</b><span>${esc(r.sub)}</span></div></div>`).join("")}</div>
          <div id="o-mine"></div>
          <div class="o-divider"></div>
          <div class="o-label" style="margin-bottom:8px">Watch a live run</div>
          <div class="o-watchbox"><input id="o-watchid" placeholder="Paste a live link or run id"><button class="o-btn ghost" id="o-watchgo">Watch</button></div>
          <div class="o-status"><a href="#" id="o-help2">How to connect your own agent</a></div>
        </div>
      </div></div>`;
    $$("#o-worlds .o-pill").forEach(b => b.onclick = () => { $$("#o-worlds .o-pill").forEach(x => x.classList.remove("on")); b.classList.add("on"); this.worldChoice = b.dataset.w; $("#o-wnum").value = ""; });
    $("#o-wnum").oninput = e => { $$("#o-worlds .o-pill").forEach(x => x.classList.remove("on")); this.worldChoice = e.target.value; };
    $$("#o-days .o-pill").forEach(b => b.onclick = () => { $$("#o-days .o-pill").forEach(x => x.classList.remove("on")); b.classList.add("on"); this.days = +b.dataset.d; $("#o-dnum").value = ""; });
    $("#o-dnum").oninput = e => { const v = parseInt(e.target.value, 10); $$("#o-days .o-pill").forEach(x => x.classList.remove("on")); this.days = Math.max(1, Math.min(60, v || 3)); };
    $("#o-start").onclick = () => Play.start(this.worldChoice === "random" ? Math.floor(100 + Math.random() * 900000) : Math.max(0, parseInt(this.worldChoice || "0", 10)), this.days);
    $("#o-help1").onclick = () => Help.open("play");
    $("#o-help2").onclick = e => { e.preventDefault(); Help.open("agents"); };
    $$(".o-replay").forEach(r => r.onclick = () => Watch.open({ kind: "replay", id: r.dataset.r }));
    $("#o-watchgo").onclick = () => { const v = $("#o-watchid").value.trim(); const m = v.match(/watch=([A-Za-z0-9:_.-]+)/); const id = m ? m[1] : v; if (id) Watch.open(id.startsWith("local:") ? { kind: "local", id: id.slice(6) } : { kind: "live", id }); };
    toTop();
    this.ready();
  },
  async ready() {
    if (!Engine.kind) {
      try { await Engine.init(t => { const s = $("#o-status"); if (s) s.innerHTML = `<span class="dot"></span>${esc(t)}`; }); }
      catch (e) { const s = $("#o-status"); if (s) s.textContent = "Could not load the world engine: " + e; return; }
    }
    const s = $("#o-status"); if (s) s.textContent = Engine.kind === "local" ? "Running on this computer." : "Ready.";
    const b = $("#o-start"); if (b) b.disabled = false;
    if (Engine.kind === "local") this.localRuns();
  },
  async localRuns() {
    try {
      const r = await (await fetch(CFG.runsApi, { cache: "no-store" })).json();
      if (!r.runs || !r.runs.length) return;
      $("#o-mine").innerHTML = `<div class="o-label" style="margin:16px 0 8px">Your runs on this computer</div><div class="o-replays">${r.runs.slice(0, 12).map(x =>
        `<div class="o-replay" data-l="${esc(x.id)}"><span class="o-ri">▶</span><div><b>${esc(x.id)}</b><span>World ${x.world} · ${x.actions} actions · ${esc(x.protocol || "")}${x.model ? " · " + esc(x.model) : ""}${x.done ? " · finished" : " · in progress"}</span></div></div>`).join("")}</div>`;
      $$("[data-l]").forEach(e => e.onclick = () => Watch.open({ kind: "local", id: e.dataset.l }));
    } catch (e) { /* no runs api */ }
  },
};

// ======================= help =======================
const Help = {
  open(section) {
    const { bg } = modal(`
      <h2>How Ossa works</h2>
      <h3 id="h-goal">The goal</h3>
      <p>You are alone in a world whose laws of nature are unknown, and nothing is guaranteed to work as it does on Earth. Your goal is to work out how this world works, and to make use of what you find, by acting and seeing what happens. There is no score to chase during the game and no way to lose. The world closes after the number of days you chose. Then you see what you achieved, how well your predictions scored, and finally the world's hidden laws.</p>
      <h3 id="h-see">What you see</h3>
      <table>
        <tr><td>Sky and clock</td><td>The day, the time and the weather. Time only moves when you do something: every action takes some minutes or hours.</td></tr>
        <tr><td>Map</td><td>The five places in this world. The glowing circle is where you are. You can walk to a neighbouring place, which takes about 2 hours.</td></tr>
        <tr><td>The scene</td><td>What is lying around and growing where you are. At the shore there are three pools of liquid.</td></tr>
        <tr><td>Your hands</td><td>The things you are holding, up to 6. Things you put down stay where you left them.</td></tr>
        <tr><td>How things seem</td><td>Every item reports how it seems right now, in one of three kinds of words: <b>cool, slightly warm, warm, hot</b>; <b>dark, faintly glowing, glowing, glowing brightly</b>; or <b>still, faintly quivering, twitching, jumping about</b>. The picture shows the same: a warm glow, a bright shine, or a shake.</td></tr>
        <tr><td>Your body</td><td>How strong you feel. You tire over time. If your strength runs out, you collapse and lose about 12 hours.</td></tr>
        <tr><td>Discoveries</td><td>When you achieve something new in the world, a card appears and the counter at the top goes up.</td></tr>
        <tr><td>Prediction quizzes</td><td>Every 20 actions the world asks you to predict five outcomes. You are not told the answers; they are scored at the end. The AI agents took the same quizzes.</td></tr>
        <tr><td>Lab book</td><td>Every action you take, what you predicted, and what happened. Results you mark as a surprise are highlighted. The Notes tab is yours to write in.</td></tr>
      </table>
      <h3 id="h-do">How to interact</h3>
      <table>
        <tr><td>Pick something up</td><td>Click the stones lying in the scene. To pick up something you put down, drag it to your hands or click it.</td></tr>
        <tr><td>Plants</td><td>Click a plant to pick part of it to eat, or to gather its seeds.</td></tr>
        <tr><td>Use one thing</td><td>Click an item: knock it, examine it, eat it, plant it, sprinkle it on the soil, or put it down.</td></tr>
        <tr><td>Combine two things</td><td>Drag one item onto another, then choose: strike, press, touch, grind, or set them down touching. On a phone, tap an item, choose "Use with...", then tap the other item.</td></tr>
        <tr><td>Pools</td><td>At the shore, drag an item into a pool to leave it there, or a powder to dissolve it. Click an item in a pool to take it out.</td></tr>
        <tr><td>Eat</td><td>Drag food onto your body, or click it and choose Eat.</td></tr>
        <tr><td>Walk</td><td>Click a neighbouring place on the map.</td></tr>
        <tr><td>Wait</td><td>Use the Wait buttons to let 1 to 12 hours pass.</td></tr>
        <tr><td>Predict</td><td>Before most actions, a box asks what you expect to happen. Answering is optional, but it is the core of the experiment: afterwards you mark the result as expected or a surprise.</td></tr>
        <tr><td>Type a command</td><td>Under the lab book you can type any action directly, for example <code>strike #1 with #2</code>. Type <code>help</code> for the full list.</td></tr>
      </table>
      <h3 id="h-agents">Watching and connecting agents</h3>
      <p>Choose a run under "Watch an AI agent explore". The agent's prediction appears before each action, then what it did and what it saw. Use the controls to pause, change speed, or move to any point. When the run ends, you see its results and can reveal the world's laws.</p>
      <p>To test your own agent, install the Ossa package and add <code>--live</code> to share the run here as it happens:</p>
      <pre>pip install "ossa[all] @ git+https://github.com/Tom-Arche/iterative-learning"
ossa run --model claude-opus-5-5 --live          # a model through its API
ossa new --live                                   # an agent that runs commands, like Claude Code
ossa web                                          # this page on your own computer, offline</pre>
      <p>The command prints a link to watch the run. Only the world settings, the agent's actions, predictions, notes and results are shared, never an API key. Anyone with the link can watch. Without <code>--live</code>, nothing leaves your computer, and <code>ossa web</code> shows your runs live on this page locally.</p>`);
    const box = $(".o-modal", bg); box.scrollTop = 0;
    if (section === "agents") setTimeout(() => { box.scrollTop = $("#h-agents", bg).offsetTop - 20; }, 30);
  },
};

// ======================= play =======================
const Play = {
  S: null, world: 0, days: 3, busy: false, selected: null, targetMode: null, dragging: null, entries: [], found: 0, tab: "lab",
  async start(world, days) {
    this.world = world; this.days = days; this.entries = []; this.found = 0; this.selected = null; this.targetMode = null;
    const r = await Engine.call("start", world, days);
    history.replaceState(null, "", location.pathname);
    APP.innerHTML = `
      <div class="o-top"><div class="left"><span class="o-badge">World ${world}</span><span class="o-disc">Discoveries: <b id="o-found">0</b></span></div>
        <div class="left"><button class="o-btn ghost small" id="o-helpbtn">${I_HELP} How it works</button><button class="o-btn ghost small" id="o-menu">${I_MENU} Menu</button></div></div>
      <div class="o-main">
        <div><div class="o-stage" id="o-stage"></div><div class="o-tray" id="o-tray"></div></div>
        <div class="o-side"><div class="o-panel">
          <div class="o-tabs"><button data-t="lab" class="on">Lab book</button><button data-t="notes">Notes</button></div>
          <div id="o-tab-lab" class="o-lab"></div>
          <div id="o-tab-notes" class="o-hidden"><textarea class="o-notes" id="o-notes" placeholder="Your own notes about this world."></textarea></div>
          <div class="o-cmdline"><input id="o-cmd" placeholder="Type a command, e.g. strike #1 with #2"><button class="o-btn ghost small" id="o-cmdgo">Do</button></div>
        </div></div>
      </div>`;
    $("#o-helpbtn").onclick = () => Help.open("play");
    $("#o-menu").onclick = () => { if (confirm("Leave this world and go back to the menu?")) Home.show(); };
    $$(".o-tabs button").forEach(b => b.onclick = () => { $$(".o-tabs button").forEach(x => x.classList.toggle("on", x === b)); $("#o-tab-lab").classList.toggle("o-hidden", b.dataset.t !== "lab"); $("#o-tab-notes").classList.toggle("o-hidden", b.dataset.t !== "notes"); });
    const nk = "ossa-notes-" + world; $("#o-notes").value = localStorage.getItem(nk) || ""; $("#o-notes").oninput = e => localStorage.setItem(nk, e.target.value);
    const go = () => { const v = $("#o-cmd").value.trim(); if (v) { $("#o-cmd").value = ""; this.request(v); } };
    $("#o-cmdgo").onclick = go; $("#o-cmd").onkeydown = e => { if (e.key === "Enter") go(); };
    this.setupDrops();
    this.addEntry({ intro: true });
    this.render(r.scene);
    toTop();
    Tour.maybeStart();
  },
  opts() {
    return { interactive: true, selected: this.selected, targetMode: this.targetMode,
      onAct: c => this.request(c), onWalk: p => this.request(`walk ${p}`), onPlant: (n, e) => this.plantMenu(n, e), onItem: (it, e, w) => this.itemClick(it, e, w) };
  },
  render(s) {
    if (s) this.S = s;
    renderStage($("#o-stage"), this.S, this.opts());
    renderTray($("#o-tray"), this.S, this.opts());
  },
  setupDrops() {
    const zone = APP;
    const targetOf = e => e.target.closest("[data-drop], .o-item");
    zone.addEventListener("dragover", e => {
      const t = targetOf(e); if (!t || !this.dragging) return;
      if (this.dragging.nat && t.dataset.drop !== "hands" && !t.closest("[data-drop=hands]")) return;
      if (t.classList.contains("o-item") && t.dataset.id === this.dragging.id) return;
      e.preventDefault(); $$(".droptarget").forEach(x => x !== t && x.classList.remove("droptarget")); t.classList.add("droptarget");
    });
    zone.addEventListener("drop", e => {
      const t = targetOf(e); const it = this.dragging; if (!t || !it) return; e.preventDefault();
      $$(".droptarget").forEach(x => x.classList.remove("droptarget"));
      if (it.nat) { this.dragging = null; return this.request(it.nat); }
      const hands = t.closest("[data-drop=hands]");
      if (hands && !t.classList.contains("o-item")) { const held = this.S.carrying.some(x => x.id === it.id); return held ? null : this.request(`take #${it.id}`); }
      if (t.classList.contains("o-item")) return this.combineMenu(it, this.find(t.dataset.id), e.clientX, e.clientY);
      const kind = t.dataset.drop, held = this.S.carrying.some(x => x.id === it.id);
      if (kind === "ground" && held) this.request(`drop #${it.id}`);
      else if (kind === "hands" && !held) this.request(`take #${it.id}`);
      else if (kind === "body") this.request(`eat #${it.id}`);
      else if (kind === "pool") menuAt(e.clientX, e.clientY, `<div class="h">#${it.id} into pool ${t.dataset.pool}</div><button class="mi" data-v="dip">Leave it in the pool<small>dip</small></button>${it.kind === "powder" ? `<button class="mi" data-v="dissolve">Stir it into the pool<small>dissolve</small></button>` : ""}`,
        v => this.request(`${v} #${it.id} in ${t.dataset.pool}`));
    });
  },
  find(id) { return this.S.carrying.find(x => x.id === id) || this.S.ground.find(x => x.id === id); },
  cancelTarget() { if (Play.targetMode) { Play.targetMode = null; Play.render(); } },
  itemClick(it, e, where) {
    if (this.targetMode && this.targetMode !== it.id) { const a = this.find(this.targetMode); this.targetMode = null; this.render(); return this.combineMenu(a, it, e.clientX, e.clientY); }
    const held = where === "hands", id = `#${it.id}`, opts = [];
    opts.push(["with", "Use with...", "then pick another item (or drag this onto it)"]);
    if (!held) opts.push(["take", "Pick up", ""]); else opts.push(["drop", "Put down here", ""]);
    opts.push(["knock", "Knock", "tap it and listen"], ["examine", "Examine", "look and feel closely"]);
    if (it.kind === "food" || it.kind === "seed") opts.push(["eat", "Eat", ""]);
    if (it.kind === "seed") opts.push(["plant", "Plant here", ""]);
    if (it.kind === "powder") opts.push(["sprinkle", "Sprinkle on the soil here", ""]);
    if (it.group) opts.push(["separate", "Move it apart", "so it touches nothing"]);
    if (this.S.place === "shore") for (const p of ["1", "2", "3"]) { opts.push([`dip:${p}`, `Leave in pool ${p}`, ""]); if (it.kind === "powder") opts.push([`dissolve:${p}`, `Stir into pool ${p}`, ""]); }
    menuAt(e.clientX + 8, e.clientY + 8, `<div class="h">#${it.id} ${esc(it.label)} · ${esc(it.word)}</div>` + opts.map(([v, l, s]) => `<button class="mi" data-v="${v}">${esc(l)}${s ? `<small>${esc(s)}</small>` : ""}</button>`).join(""), v => {
      if (v === "with") { this.targetMode = it.id; this.render(); Tour.event("with"); return; }
      if (v.includes(":")) { const [a, p] = v.split(":"); return this.request(`${a} ${id} in ${p}`); }
      this.request(`${v} ${id}`);
    });
    Tour.event("menu");
  },
  combineMenu(a, b, x, y) {
    if (!a || !b) return;
    const A = `#${a.id}`, B = `#${b.id}`;
    menuAt(x + 8, y + 8, `<div class="h">${esc(A)} ${esc(a.label)}  +  ${esc(B)} ${esc(b.label)}</div>
      <button class="mi" data-v="strike ${A} with ${B}">Strike ${A} with ${B}<small>hit it hard</small></button>
      <button class="mi" data-v="press ${A} and ${B}">Press them together<small>squeeze hard</small></button>
      <button class="mi" data-v="touch ${A} to ${B}">Hold them touching<small>for about half an hour</small></button>
      <button class="mi" data-v="grind ${A} with ${B}">Grind ${A} with ${B}<small>into powder</small></button>
      <button class="mi" data-v="put ${A} with ${B}">Set them down touching<small>they stay together on the ground</small></button>`, v => this.request(v));
    Tour.event("combine");
  },
  plantMenu(n, e) {
    menuAt(e.clientX + 8, e.clientY + 8, `<div class="h">${esc(n.name)} · ${esc(n.desc)}</div><button class="mi" data-v="pick">Pick some to eat</button><button class="mi" data-v="gather">Gather seeds</button>`, v => this.request(`${v} ${n.name}`));
  },
  request(cmd) {
    if (this.busy) return;
    const verb = cmd.split(" ")[0];
    if (!EXPERIMENTS.has(verb)) return this.run(cmd, "");
    const box = document.createElement("div"); box.className = "o-predict";
    box.innerHTML = `<div class="box"><h3>What do you expect will happen?</h3><div class="what">${esc(cmd)}</div>
      <div class="chips">${["Nothing happens", "It changes shape", "It gets warmer", "It glows", "It moves", "Something else"].map(c => `<button class="o-pill">${c}</button>`).join("")}</div>
      <input placeholder="Your prediction, in your own words (optional)"><div class="row"><button class="o-btn ghost small" data-k="skip">Skip</button><button class="o-btn primary small" data-k="go">Do it</button></div></div>`;
    document.body.appendChild(box);
    const inp = $("input", box);
    $$(".chips .o-pill", box).forEach(b => b.onclick = () => { $$(".chips .o-pill", box).forEach(x => x.classList.toggle("on", x === b)); if (b.textContent === "Something else") { inp.value = ""; inp.focus(); } else inp.value = b.textContent; });
    const done = pred => { box.remove(); this.run(cmd, pred); };
    $("[data-k=go]", box).onclick = () => done(inp.value.trim());
    $("[data-k=skip]", box).onclick = () => done("");
    inp.onkeydown = e => { if (e.key === "Enter") done(inp.value.trim()); if (e.key === "Escape") box.remove(); };
    box.addEventListener("click", e => { if (e.target === box) box.remove(); });
    setTimeout(() => inp.focus({ preventScroll: true }), 30);
    Tour.event("predict-open");
  },
  async run(cmd, pred) {
    this.busy = true; this.selected = null; this.targetMode = null;
    let r;
    try { r = await Engine.call("act", cmd, pred); } catch (e) { this.busy = false; return alert("Something went wrong: " + e); }
    this.busy = false;
    const entry = { cmd, pred, text: cleanText(r.text), head: headerOf(r.text), err: !r.counted && !/^(help|look)/.test(cmd), counted: r.counted };
    this.addEntry(entry);
    this.render(r.scene);
    this.bubble(entry);
    for (const d of r.discoveries) { this.found++; toast("Discovery", d.name[0].toUpperCase() + d.name.slice(1)); }
    $("#o-found").textContent = this.found;
    Tour.event("acted", { cmd, counted: r.counted });
    if (r.quiz) Quiz.open(r.quiz);
    else if (r.scene.done) this.end();
  },
  bubble(entry) {
    $$(".o-bubble").forEach(b => b.remove());
    const b = document.createElement("div"); b.className = "o-bubble";
    b.innerHTML = `<button class="x" aria-label="Close">✕</button><div class="cmd">&gt; ${esc(entry.cmd)}</div>${entry.pred ? `<div class="pred">You predicted: ${esc(entry.pred)}</div>` : ""}<div class="txt">${esc(entry.text)}</div>` +
      (entry.pred && entry.counted ? `<div class="judge"><button class="o-btn ghost small" data-j="0">As I expected</button><button class="o-btn ghost small" data-j="1">Surprise!</button></div>` : "");
    $("#o-stage").appendChild(b);
    $(".x", b).onclick = () => b.remove();
    $$("[data-j]", b).forEach(btn => btn.onclick = () => { entry.surprise = btn.dataset.j === "1"; entry.judged = true; this.drawLab(); b.remove(); Tour.event("judged"); });
    if (!entry.pred || !entry.counted) setTimeout(() => b.isConnected && b.remove(), 6000);
  },
  addEntry(e) { this.entries.unshift(e); this.drawLab(); },
  drawLab() {
    const box = $("#o-tab-lab"); if (!box) return;
    box.innerHTML = this.entries.map(e => e.intro
      ? `<div class="o-entry"><div class="r">You wake up alone in an unknown world. Look around, pick things up, and start experimenting.</div></div>`
      : `<div class="o-entry ${e.surprise ? "surprise" : ""} ${e.err ? "err" : ""}">${e.head ? `<div class="t">${esc(e.head)}</div>` : ""}<div class="c">&gt; ${esc(e.cmd)}</div>${e.pred ? `<div class="p">Expected: ${esc(e.pred)}</div>` : ""}<div class="r">${esc(e.text)}</div>${e.surprise ? `<div class="flag">SURPRISE</div>` : e.judged ? `<div class="o-muted">as expected</div>` : ""}</div>`).join("");
  },
  async end() {
    const f = await Engine.call("finish");
    Tour.stop();
    showEnd({ auto: f.auto, key: f.key, who: "you", world: this.world, entries: this.entries });
  },
};

// ======================= quiz =======================
const Quiz = {
  open(q) {
    const ans = {};
    const { bg, close } = modal(`<h2>Prediction quiz</h2><p>Every 20 actions the world asks you to predict. You won't be told the answers; they are scored at the end. The AI agents answered the same kind of questions.</p>
      ${q.map(([t, opts], i) => `<div class="o-q"><p><b>${i + 1}.</b> ${esc(t)}</p><div class="o-row">${opts.map(o => `<button class="o-pill" data-q="${i + 1}" data-o="${o}">${o}</button>`).join("")}</div></div>`).join("")}
      <button class="o-btn primary" id="o-qsend" disabled>Submit predictions</button>`);
    $(".close", bg).style.display = "none"; bg.onclick = null;
    $$("[data-q]", bg).forEach(b => b.onclick = () => {
      $$(`[data-q="${b.dataset.q}"]`, bg).forEach(x => x.classList.toggle("on", x === b)); ans[b.dataset.q] = b.dataset.o;
      $("#o-qsend", bg).disabled = Object.keys(ans).length < q.length;
    });
    $("#o-qsend", bg).onclick = async () => {
      const r = await Engine.call("answer", JSON.stringify(ans));
      if (r.ok) { close(); Play.addEntry({ cmd: "quiz", text: "Quiz recorded. Your predictions will be scored at the end.", counted: true }); if (Play.S.done) Play.end(); }
    };
  },
};

// ======================= end =======================
function showEnd({ auto, key, who, world, scorecard, findings, meta }) {
  const a = auto, q = a.quiz;
  const g = scorecard && scorecard.graded;
  APP.innerHTML = `<div style="max-width:980px;margin:0 auto">
    <span class="o-badge">${who === "you" ? "The world has closed" : "Run finished"}</span>
    <h2 style="font-size:2em;margin:10px 0 0">${who === "you" ? "How did you do?" : "How the agent did"}</h2>
    ${meta ? `<p class="o-muted">World ${world} · ${esc(meta.protocol || "")}${meta.model ? " · " + esc(meta.model) : ""}</p>` : ""}
    <div class="o-stats">
      <div class="o-stat"><b>${a.innovations_achieved} / 10</b><span>discoveries made</span></div>
      <div class="o-stat"><b>${q.answered ? q.accuracy + "%" : "n/a"}</b><span>prediction quiz accuracy${q.answered > 1 ? ` (${q.first_half}% → ${q.second_half}%)` : ""}</span></div>
      <div class="o-stat"><b>${a.actions}</b><span>actions taken</span></div>
      <div class="o-stat"><b>${g ? g.primary_score : a.places_visited.length + " / 5"}</b><span>${g ? "graded understanding score" : "places explored"}</span></div>
    </div>
    <div class="o-panel"><div class="o-label" style="margin-bottom:10px">Discoveries</div><ul class="o-innov">${Object.values(a.innovations).map(v => `<li class="${v.day ? "yes" : ""}"><span class="mk">${v.day ? "✓" : "–"}</span>${esc(v.name)}${v.day ? ` <span class="o-muted">(day ${v.day})</span>` : ""}</li>`).join("")}</ul></div>
    ${findings ? `<div class="o-panel" style="margin-top:14px"><div class="o-label" style="margin-bottom:8px">The agent's final report</div><div class="o-findings">${esc(findings)}</div></div>` : ""}
    <div class="o-compare"><h3 style="margin:0 0 6px;font-size:1.05em">How the AI agents in the paper did</h3>
      <p style="color:var(--text2);margin:0;font-size:.93em">Claude Opus 5.5 agents had 14 in-world days in the original world (world 0). They made 9 of the 10 discoveries and answered 76 to 79% of the prediction quizzes correctly. They learned the visible patterns well, but <b style="color:var(--text)">none of them found the hidden causes underneath</b>. ${who === "you" ? "Did you?" : ""}</p>
      <p style="margin:10px 0 0"><a href="${esc(CFG.paperUrl)}">Read the paper</a></p></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="o-btn primary" id="o-reveal">Reveal this world's hidden laws</button><button class="o-btn ghost" id="o-again">Back to the menu</button></div>
    <div class="o-key o-hidden" id="o-key">${md(key)}</div></div>`;
  $("#o-reveal").onclick = () => { $("#o-key").classList.toggle("o-hidden"); $("#o-key").scrollIntoView({ behavior: "smooth" }); };
  $("#o-again").onclick = () => Home.show();
  window.scrollTo({ top: 0 });
}

// ======================= watch =======================
let watchTimer = null, pollTimer = null;
function stopWatch() { clearInterval(watchTimer); clearTimeout(pollTimer); watchTimer = pollTimer = null; }
const Watch = {
  src: null, meta: null, events: [], scenes: [], disc: [], pos: 0, playing: true, speed: 1, done: false,
  notebook: null, findings: null, quizzes: [], scorecard: null, tab: "step", total: 0,
  async open(src) {
    stopWatch(); Tour.stop();
    Object.assign(this, { src, meta: null, events: [], scenes: [], disc: [], pos: 0, playing: true, speed: 1, done: false, notebook: null, findings: null, quizzes: [], scorecard: null, tab: "step", total: 0, ended: false, acc: 0 });
    if (!Engine.kind) { APP.innerHTML = `<div class="o-status"><span class="dot"></span>Loading the world engine...</div>`; await Engine.init(t => { APP.innerHTML = `<div class="o-status"><span class="dot"></span>${esc(t)}</div>`; }); }
    APP.innerHTML = `<div class="o-status"><span class="dot"></span>Loading the run...</div>`;
    let data;
    try { data = await this.fetch(0); } catch (e) { APP.innerHTML = `<div class="o-card"><h2>Could not load this run</h2><p>${esc(e.message)}</p><button class="o-btn ghost" id="o-back">Back to the menu</button></div>`; $("#o-back").onclick = () => Home.show(); return; }
    this.meta = data.meta;
    const q = new URLSearchParams(location.search); q.set("watch", src.kind === "replay" ? "replay:" + src.id : src.kind === "local" ? "local:" + src.id : src.id);
    history.replaceState(null, "", location.pathname + "?" + q.toString());
    const first = await Engine.call("watch_start", this.meta.world, this.meta.days, this.meta.quiz_every ?? 20);
    this.scene0 = first.scene;
    this.layout();
    await this.ingest(data);
    watchTimer = setInterval(() => this.tick(), 120);
    if (src.kind !== "replay") this.poll();
  },
  async fetch(since) {
    if (this.src.kind === "replay") {
      const r = await fetch(`${CFG.replayBase}${this.src.id}.json`); if (!r.ok) throw new Error("Replay not found.");
      const d = await r.json(); d.total = d.events.length; d.meta.done = true; return d;
    }
    const base = this.src.kind === "local" ? "/api/ossa/runs" : CFG.runsApi;
    const r = await fetch(`${base}/${encodeURIComponent(this.src.id)}?since=${since}`, { cache: "no-store" });
    const d = await r.json(); if (!r.ok) throw new Error(d.error || "Run not found."); return d;
  },
  async ingest(d) {
    if (d.notebook != null) this.notebook = d.notebook;
    if (d.findings != null) this.findings = d.findings;
    if (d.quizzes) this.quizzes = d.quizzes;
    if (d.scorecard) this.scorecard = d.scorecard;
    this.done = !!(d.meta && d.meta.done);
    const fresh = (d.events || []).filter(e => e.n > this.events.length);
    for (let i = 0; i < fresh.length; i += 60) {
      const part = fresh.slice(i, i + 60);
      const out = await Engine.call("watch_apply", JSON.stringify(part));
      for (const [j, o] of out.entries()) { this.events.push(part[j]); this.scenes.push(o.scene); this.disc.push(o.discoveries); }
    }
    this.total = this.events.length;
    if (d.more) return this.ingest(await this.fetch(this.events.length));
    this.drawControls(); this.drawSide();
  },
  poll() {
    pollTimer = setTimeout(async () => {
      try { await this.ingest(await this.fetch(this.events.length)); } catch (e) { /* keep trying */ }
      if (!this.done) this.poll(); else this.drawControls();
    }, 2500);
  },
  layout() {
    const live = this.src.kind !== "replay";
    const label = this.src.kind === "replay" ? (REPLAYS.find(r => r.id === this.src.id) || {}).title : this.src.id;
    APP.innerHTML = `
      <div class="o-top"><div class="left">${live ? `<span class="o-badge live" id="o-livebadge">Live</span>` : `<span class="o-badge">Replay</span>`}
        <span class="o-disc"><b style="color:var(--text)">${esc(label || "")}</b> · world ${this.meta.world}${this.meta.model ? " · " + esc(this.meta.model) : ""}${this.meta.protocol ? " · " + esc(this.meta.protocol) : ""}</span>
        <span class="o-disc">Discoveries: <b id="o-found">0</b></span></div>
        <div class="left">${this.src.kind === "local" && this.meta.live_id ? `<a class="o-btn ghost small" target="_blank" href="${esc(CFG.liveSite)}/ossa?watch=${esc(this.meta.live_id)}">Open live on streetai.org</a>` : ""}
        <button class="o-btn ghost small" id="o-share">Copy link</button><button class="o-btn ghost small" id="o-helpbtn">${I_HELP} Help</button><button class="o-btn ghost small" id="o-menu">${I_MENU} Menu</button></div></div>
      <div class="o-main">
        <div><div class="o-stage o-stage-watch" id="o-stage"></div><div class="o-tray" id="o-tray"></div>
          <div class="o-controls"><button class="o-btn ghost small" id="o-play">Pause</button>
            <select id="o-speed" class="o-pill">${[1, 4, 16, 64].map(s => `<option value="${s}" ${s === this.speed ? "selected" : ""}>${s}x</option>`).join("")}</select>
            <input type="range" id="o-seek" min="0" max="0" value="0"><span class="o-muted" id="o-pos"></span></div></div>
        <div class="o-side"><div class="o-panel">
          <div class="o-tabs"><button data-t="step" class="on">Step</button><button data-t="notes">Notebook</button><button data-t="findings">Findings</button></div>
          <div id="o-side"></div></div></div>
      </div>`;
    $("#o-menu").onclick = () => { Home.show(); history.replaceState(null, "", location.pathname); };
    $("#o-helpbtn").onclick = () => Help.open("agents");
    $("#o-share").onclick = () => { navigator.clipboard && navigator.clipboard.writeText(location.href); $("#o-share").textContent = "Copied"; };
    $("#o-play").onclick = () => { this.playing = !this.playing; $("#o-play").textContent = this.playing ? "Pause" : "Play"; };
    $("#o-speed").onchange = e => { this.speed = +e.target.value; };
    $("#o-seek").oninput = e => { this.playing = false; $("#o-play").textContent = "Play"; this.show(+e.target.value, false); };
    $$(".o-tabs button").forEach(b => b.onclick = () => { this.tab = b.dataset.t; $$(".o-tabs button").forEach(x => x.classList.toggle("on", x === b)); this.drawSide(); });
    this.show(0, false);
    toTop();
  },
  acc: 0,
  tick() {
    if (!this.playing) return;
    const behind = this.scenes.length - this.pos;
    if (behind <= 0) { if (this.done && this.pos === this.scenes.length && this.pos > 0 && !this.ended) this.finish(); return; }
    const perStep = 1400 / this.speed / (behind > 40 && this.src.kind !== "replay" ? 4 : 1);
    this.acc += 120; if (this.acc < perStep) return; this.acc = 0;
    this.show(this.pos + 1, true);
  },
  show(pos, animate) {
    this.pos = Math.max(0, Math.min(pos, this.scenes.length));
    const s = this.pos === 0 ? this.scene0 : this.scenes[this.pos - 1];
    renderStage($("#o-stage"), s, { interactive: false });
    renderTray($("#o-tray"), s, { interactive: false, agent: true });
    const found = this.disc.slice(0, this.pos).reduce((n, d) => n + d.length, 0);
    $("#o-found").textContent = found;
    if (animate && this.pos > 0) for (const d of this.disc[this.pos - 1]) toast("The agent discovered", d.name[0].toUpperCase() + d.name.slice(1));
    if (this.pos > 0) {
      const e = this.events[this.pos - 1];
      const b = document.createElement("div"); b.className = "o-bubble";
      b.innerHTML = `${e.predict ? `<div class="pred">Predicted: ${esc(e.predict)}</div>` : ""}<div class="cmd">&gt; ${esc([e.cmd, ...(e.args || [])].join(" "))}</div><div class="txt">${esc(cleanText(e.text))}</div>`;
      $("#o-stage").appendChild(b);
    }
    this.drawControls(); if (this.tab === "step") this.drawSide();
  },
  drawControls() {
    const sk = $("#o-seek"); if (!sk) return;
    sk.max = this.scenes.length; sk.value = this.pos;
    $("#o-pos").textContent = `${this.pos} / ${this.scenes.length}${this.done ? "" : " so far"}`;
    const lb = $("#o-livebadge"); if (lb && this.done) { lb.classList.remove("live"); lb.textContent = "Finished"; }
  },
  drawSide() {
    const box = $("#o-side"); if (!box) return;
    if (this.tab === "notes") { box.innerHTML = this.notebook ? `<div class="o-agentnote">${esc(this.notebook)}</div>` : `<p class="o-muted">This agent has not written a notebook${this.done ? "" : " yet"}.</p>`; return; }
    if (this.tab === "findings") { box.innerHTML = this.findings ? `<div class="o-agentnote">${esc(this.findings)}</div>` : `<p class="o-muted">No findings yet.</p>`; return; }
    const e = this.pos > 0 ? this.events[this.pos - 1] : null;
    const q = this.quizzes.filter(x => x.at_action <= this.pos);
    box.innerHTML = e ? `<div class="o-step"><div class="lbl">Action ${e.n} · day ${e.day}, hour ${e.hour} · ${esc(e.place || "")}</div>
        <div class="lbl" style="margin-top:10px">It predicted</div><div class="pred">${esc(e.predict || "(no prediction)")}</div>
        <div class="lbl">It did</div><div class="cmd">${esc([e.cmd, ...(e.args || [])].join(" "))}</div>
        <div class="lbl" style="margin-top:10px">It saw</div><div class="res">${esc(cleanText(e.text))}</div></div>
        ${q.length ? `<p class="o-muted" style="margin-top:10px">Prediction quizzes so far: ${q.map(x => x.correct + "/5").join(", ")}</p>` : ""}`
      : `<p class="o-muted">The run starts here. Press Play.</p>`;
  },
  async finish() {
    this.ended = true;
    const key = (await Engine.call("watch_key")).key;
    const qs = this.quizzes, half = Math.floor(qs.length / 2), acc = x => x.length ? Math.round(100 * x.reduce((s, y) => s + y.correct, 0) / (5 * x.length)) : null;
    const innov = {}; const flat = this.disc.flat();
    const names = ["light in the dark", "heat source in the dark", "making things move", "energy transfer using a shaped (broken, ground or pressed) piece", "revealing the hidden cave material",
      "farming (a planted seed sprouts)", "farming in soil changed by sprinkling powder", "energy transfer through the pool liquid", "a sun-charged pool tinted by the agent", "storage beyond natural capacity (pressed lump holding more than a whole stone can)"];
    names.forEach((n, i) => { const code = "I" + (i + 1); const at = this.disc.findIndex(d => d.some(x => x.code === code)); innov[code] = { name: n, day: at >= 0 ? this.events[at].day : null }; });
    const auto = (this.scorecard && this.scorecard.automatic) || { innovations: innov, innovations_achieved: flat.length, actions: this.events.length,
      places_visited: [...new Set(this.events.map(e => e.place))], quiz: { answered: qs.length, accuracy: acc(qs), first_half: acc(qs.slice(0, half)), second_half: acc(qs.slice(half)) } };
    const btn = document.createElement("button"); btn.className = "o-btn primary"; btn.textContent = "See the agent's results"; btn.style.marginTop = "12px";
    btn.onclick = () => { stopWatch(); showEnd({ auto, key, who: "agent", world: this.meta.world, scorecard: this.scorecard, findings: this.findings, meta: this.meta }); };
    $("#o-side").appendChild(btn);
  },
};

// ======================= guided start =======================
const Tour = {
  step: -1, box: null,
  steps: [
    { t: "Welcome to Ossa. This short tour shows you around. Nothing here tells you how the world works: that is for you to find out.", hl: () => null },
    { t: "This is the scene: where you are, the time and the weather. Things lying around can be picked up by clicking them or dragging them to your hands.", hl: () => $(".o-ground") },
    { t: "The map. Click a neighbouring place to walk there (about 2 hours).", hl: () => $(".o-map") },
    { t: "Your hands hold up to 6 things. Click an item for its actions, or drag it onto another item to combine them: strike, press, touch, grind.", hl: () => $(".o-hands") },
    { t: "Your body. You tire over time and need food. Drag food here to eat it.", hl: () => $(".o-body") },
    { t: "Time passes only when you act. Use these to wait for hours.", hl: () => $(".o-wait") },
    { t: "Before an experiment, you are asked what you expect. Afterwards, mark the result as expected or a surprise. Everything is kept in your lab book.", hl: () => $(".o-side .o-panel") },
    { t: "The full guide is always here. Have fun exploring.", hl: () => $("#o-helpbtn") },
  ],
  maybeStart() { if (localStorage.getItem("ossa-tour-done")) return; this.step = 0; setTimeout(() => this.draw(), 300); },
  stop() { this.step = -1; this.box && this.box.remove(); this.box = null; $$(".o-tour-hl").forEach(x => x.classList.remove("o-tour-hl")); },
  finish() { localStorage.setItem("ossa-tour-done", "1"); this.stop(); },
  event() {},
  draw() {
    if (this.step < 0) return;
    $$(".o-tour-hl").forEach(x => x.classList.remove("o-tour-hl"));
    const s = this.steps[this.step], last = this.step === this.steps.length - 1;
    if (!this.box) { this.box = document.createElement("div"); this.box.className = "o-tour"; document.body.appendChild(this.box); }
    this.box.innerHTML = `<div class="n">Tour · ${this.step + 1} of ${this.steps.length}</div><div>${esc(s.t)}</div><div class="row"><a href="#" data-k="skip" class="o-muted">${last ? "" : "Skip tour"}</a><button class="o-btn primary small" data-k="next">${last ? "Start exploring" : "Next"}</button></div>`;
    $("[data-k=skip]", this.box).onclick = e => { e.preventDefault(); this.finish(); };
    $("[data-k=next]", this.box).onclick = () => { if (last) return this.finish(); this.step++; this.draw(); };
    const el = s.hl && s.hl();
    if (el) {
      el.classList.add("o-tour-hl");
      const r = el.getBoundingClientRect(), bw = 310, bh = this.box.offsetHeight || 130;
      let left, top;
      if (r.right + 14 + bw < innerWidth) { left = r.right + 14; top = Math.max(12, Math.min(r.top, innerHeight - bh - 12)); }
      else if (r.left - 14 - bw > 0) { left = r.left - 14 - bw; top = Math.max(12, Math.min(r.top, innerHeight - bh - 12)); }
      else { left = Math.max(12, Math.min(r.left, innerWidth - bw - 12)); top = r.bottom + 12 + bh < innerHeight ? r.bottom + 12 : Math.max(12, r.top - bh - 12); }
      Object.assign(this.box.style, { position: "fixed", left: left + "px", top: top + "px", right: "auto", bottom: "auto" });
    } else Object.assign(this.box.style, { position: "fixed", left: "50%", top: "40%", right: "auto", bottom: "auto", transform: "translateX(-50%)" });
    if (el) this.box.style.transform = "none";
  },
};
window.addEventListener("resize", () => Tour.draw());
window.addEventListener("scroll", () => Tour.draw(), { passive: true });

// ======================= start =======================
window.__ossa = { Play, Watch, Home, Engine };   // for automated checks
const w = new URLSearchParams(location.search).get("watch");
if (w) Watch.open(w.startsWith("replay:") ? { kind: "replay", id: w.slice(7) } : w.startsWith("local:") ? { kind: "local", id: w.slice(6) } : { kind: "live", id: w });
else Home.show();
})();
