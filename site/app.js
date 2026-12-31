"use strict";
const $ = id => document.getElementById(id);
// All text from Roblox goes through textContent, so a game name can never run as code.
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === "class" ? n.className = v : k.startsWith("on") ? n[k] = v : v != null && n.setAttribute(k, v);
  n.append(...kids.filter(k => k != null));
  return n;
}
const compact = n => n == null ? "–" : new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 2 }).format(n);
const full = n => new Intl.NumberFormat("en").format(n);
const pct = n => n == null ? "–" : (n > 0 ? "+" : "") + Math.round(n) + "%";
const date = s => s ? new Date(s + "T00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–";
const https = u => /^https:\/\//.test(u || "") ? u : null;
const ago = d => d == null ? "–" : d < 1 ? "Today" : d < 14 ? `${d} day${d > 1 ? "s" : ""} ago` : d < 60 ? `${Math.floor(d / 7)} weeks ago` : d < 730 ? `${Math.floor(d / 30.4)} months ago` : `${Math.floor(d / 365)} years ago`;

let D, growth = null, shown = 50, saved = new Set();
try { saved = new Set(JSON.parse(localStorage.getItem("saved") || "[]")); } catch {}

// label, value to sort by, 1 = smallest first
const SORTS = {
  players: ["Most players", g => g.playing, -1], growth: ["Fastest growing", g => growth && g[growth], -1], earn: ["Top earnings", g => g.rev[1], -1],
  rank: ["Earning rank", g => g.rank, 1], newest: ["Newest", g => g.age, 1], likes: ["Most liked", g => g.likes, -1],
};
const FIELDS = ["q", "genre", "players", "earn", "age"];
const between = (v, r) => { if (!r) return true; const [a, b] = r.split("-"); return v >= +a && (b === "" || v < +b); };

function rows() {
  const f = Object.fromEntries(FIELDS.map(k => [k, $(k).value.trim()])), q = f.q.toLowerCase(), [, val, dir] = SORTS[$("sort").value];
  return D.games.filter(g => (!q || `${g.name} ${g.creator}`.toLowerCase().includes(q)) && (!f.genre || g.genre === f.genre) && between(g.playing, f.players) && between(g.rev[1], f.earn)
      && (!f.age || (g.age != null && g.age <= +f.age)) && (!$("saved").checked || saved.has(g.id)))
    .sort((a, b) => { const x = val(a), y = val(b); return x == null || y == null ? (x == null) - (y == null) || b.playing - a.playing : (x - y) * dir || b.playing - a.playing; });
}

const icon = g => https(g.icon) ? el("img", { src: g.icon, alt: "", loading: "lazy" }) : el("span", { class: "noimg" });
const trend = n => n == null ? "na" : n > 0 ? "up" : n < 0 ? "down" : "";
const usd = n => "$" + compact(n);

// The estimate in plain words.
function explain(g) {
  const step = (...t) => el("li", {}, ...t), b = t => el("b", {}, t);
  return [
    el("p", { class: "lead" }, `About ${usd(g.rev[1] * D.usd)} a month`),
    el("ol", {},
      step(b(`${compact(g.vpd * 30)} visits`), " a month"),
      step("Creator keeps about ", b(`${D.rpv.mid} Robux`), " per visit, after Roblox takes its ", b(`${Math.round(D.cut * 100)}%`)),
      step(`That is ${compact(g.rev[1])} Robux, cashed out at `, b(`$${D.usd}`), " each")),
    el("p", { class: "note" }, `Could be anywhere from ${usd(g.rev[0] * D.usd)} to ${usd(g.rev[2] * D.usd)}.` + (g.measured ? "" : " It gets more accurate after a full day of tracking."))];
}
const tip = $("tip");
let tipFor = null;
function hideTip() { tip.hidden = true; if (tipFor) tipFor.setAttribute("aria-expanded", "false"); tipFor = null; }
function info(g) {
  const btn = el("button", { type: "button", class: "info", "aria-label": `How ${g.name} earnings are estimated`, "aria-expanded": "false", "aria-describedby": "tip" }, "i");
  const show = () => {
    if (tipFor !== btn) hideTip();
    tip.replaceChildren(...explain(g)); tip.hidden = false; tipFor = btn; btn.setAttribute("aria-expanded", "true");
    const r = btn.getBoundingClientRect(), t = tip.getBoundingClientRect(), below = r.bottom + 8 + t.height <= innerHeight;
    tip.style.left = Math.max(12, Math.min(innerWidth - t.width - 12, r.left + r.width / 2 - t.width / 2)) + "px";
    tip.style.top = (below ? r.bottom + 6 : Math.max(12, r.top - t.height - 6)) + "px";
  };
  btn.onpointerenter = e => { if (e.pointerType === "mouse") show(); };
  btn.onpointerleave = e => { if (e.pointerType === "mouse") hideTip(); };
  btn.onblur = hideTip;
  // Tapping works too, and never opens the game behind the icon.
  btn.onclick = e => { e.stopPropagation(); e.pointerType === "mouse" || tipFor !== btn ? show() : hideTip(); };
  return btn;
}
addEventListener("scroll", hideTip, { passive: true });
addEventListener("keydown", e => { if (e.key === "Escape") hideTip(); });

// Screenshots load only when a game is first opened.
let shots;
const loadShots = () => shots ??= fetch("shots.json").then(r => r.ok ? r.json() : {}).catch(() => ({}));
async function pictures(g, box) {
  const urls = ((await loadShots())[g.id] || []).filter(https);
  if (!urls.length) { box.remove(); return; }
  const main = el("img", { class: "main", src: urls[0], alt: `Screenshot of ${g.name}` });
  box.replaceChildren(main);
  if (urls.length > 1) box.append(el("div", { class: "thumbs" }, ...urls.map((u, i) => {
    const b = el("button", { type: "button", "aria-label": `Show picture ${i + 1}`, "aria-pressed": String(!i), onclick: () => { main.src = u; for (const x of b.parentNode.children) x.setAttribute("aria-pressed", String(x === b)); } }, el("img", { src: u, alt: "" }));
    return b;
  })));
}

const money = g => (g.measured ? "" : "about ") + compact(g.rev[1]);

function draw() {
  const cols = ["Game", "Players online", ...(growth ? [growth === "d7" ? "7-day growth" : "1-day growth"] : []), "Robux earnings/mo (est.)", "$ earnings/mo (est.)", "Earning rank", "Created", "Likes"];
  $("head").replaceChildren(...cols.map(c => el("th", { scope: "col", class: c === "Likes" || c === "Earning rank" ? "opt" : "" }, c)));
  const list = rows();
  $("body").replaceChildren(...list.slice(0, shown).map(g => el("tr", { onclick: () => open(g) },
    el("td", {}, el("button", { type: "button", class: "game" }, icon(g), el("span", {}, el("span", { class: "n" }, g.name), el("span", { class: "s" }, g.genre)))),
    el("td", { class: "phone big", "data-l": "Players online" }, full(g.playing)),
    growth ? el("td", { class: `phone ${trend(g[growth])}`, "data-l": cols[2] }, pct(g[growth])) : null,
    el("td", { class: "phone", "data-l": "Robux earnings/mo (est.)" }, el("span", { class: "big" }, money(g))),
    el("td", { class: "phone", "data-l": "$ earnings/mo (est.)" }, el("span", { class: "amount" }, el("span", { class: "big" }, usd(g.rev[1] * D.usd)), info(g))),
    el("td", { class: "opt" + (g.rank ? "" : " na") }, g.rank ? `#${g.rank}` : "–"),
    el("td", { class: "phone", "data-l": "Created" }, ago(g.age)),
    el("td", { class: "opt" }, g.likes == null ? "–" : g.likes + "%"))));
  let active = $("saved").checked;
  for (const k of FIELDS) { const on = $(k).value.trim() !== ""; $(k).classList.toggle("on", on); active ||= on; }
  $("clear").hidden = !active;
  $("count").textContent = `${full(list.length)} game${list.length === 1 ? "" : "s"}`;
  document.querySelector("table").hidden = !list.length;
  $("empty").hidden = !!list.length;
  $("empty").textContent = $("saved").checked && !saved.size ? "No saved games yet. Open a game and choose Save." : "No games match these filters. Try widening one of them.";
  $("more").hidden = list.length <= shown;
}

function lineChart(g) {
  if (g.series.length < 2) return el("p", { class: "na" }, "The chart starts after two days of tracking.");
  const W = 560, H = 180, L = 46, B = 24, T = 12, top = Math.max(...g.series, 1);
  const x = i => L + i / (g.series.length - 1) * (W - L - 8), y = v => T + (1 - v / top) * (H - T - B);
  const ns = "http://www.w3.org/2000/svg", s = (t, a, txt) => { const n = document.createElementNS(ns, t); for (const k in a) n.setAttribute(k, a[k]); if (txt != null) n.textContent = txt; return n; };
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Average players per day, from ${full(g.series[0])} to ${full(g.series.at(-1))}` });
  for (const v of [0, top / 2, top]) svg.append(s("line", { x1: L, x2: W - 8, y1: y(v), y2: y(v), stroke: "var(--line)" }), s("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end" }, compact(Math.round(v))));
  svg.append(s("text", { x: L, y: H - 4 }, date(g.days[0])), s("text", { x: W - 8, y: H - 4, "text-anchor": "end" }, date(g.days.at(-1))));
  svg.append(s("polyline", { points: g.series.map((v, i) => x(i) + "," + y(v)).join(" "), fill: "none", stroke: "var(--blue)", "stroke-width": 2, "stroke-linejoin": "round" }));
  const dot = s("circle", { r: 5, fill: "var(--blue)", stroke: "var(--page)", "stroke-width": 2, visibility: "hidden" }); svg.append(dot);
  const mark = el("div", { class: "tip", hidden: "" }), box = el("div", { class: "chart" }, svg, mark);
  box.onpointermove = e => {
    const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(g.series.length - 1, Math.round(((e.clientX - r.left) / r.width * W - L) / (W - L - 8) * (g.series.length - 1))));
    dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(g.series[i])); dot.setAttribute("visibility", "visible");
    mark.hidden = false; mark.textContent = `${date(g.days[i])}: ${full(g.series[i])}`; mark.style.left = Math.max(16, Math.min(82, x(i) / W * 100)) + "%";
  };
  box.onpointerleave = () => { mark.hidden = true; dot.setAttribute("visibility", "hidden"); };
  return box;
}

function open(g) {
  hideTip();
  const shotBox = el("div", { class: "shots" });
  pictures(g, shotBox);
  const fact = (k, v) => el("div", {}, el("dt", {}, k), el("dd", {}, v)), label = () => saved.has(g.id) ? "Remove from saved" : "Save";
  const save = el("button", { type: "button", onclick: () => { saved.has(g.id) ? saved.delete(g.id) : saved.add(g.id); try { localStorage.setItem("saved", JSON.stringify([...saved])); } catch {} save.textContent = label(); draw(); } }, label());
  $("pbody").replaceChildren(
    el("div", { class: "ptop" }, icon(g), el("div", {}, el("h2", { id: "pname" }, g.name), el("p", {}, `By ${g.creator || "unknown creator"}`), el("p", {}, g.genre + (g.sub ? `, ${g.sub}` : "")))),
    shotBox,
    el("div", { class: "money" }, el("h3", {}, "Estimated earnings"), ...explain(g)),
    el("dl", {}, fact("Players online", full(g.playing)), fact("Total visits", compact(g.visits)), fact("Likes", g.likes == null ? "–" : g.likes + "%"), fact("Favorites", compact(g.fav)), fact("Created", date(g.created)), fact("Last updated", date(g.updated)), fact("Earning rank", g.rank ? `#${g.rank}` : "Not ranked"), fact("7-day growth", pct(g.d7))),
    el("h3", {}, "Players over time"), lineChart(g),
    el("div", { class: "acts" }, g.place ? el("a", { href: `https://www.roblox.com/games/${+g.place}`, target: "_blank", rel: "noopener" }, "Open on Roblox") : null, save, el("button", { type: "button", class: "close", onclick: () => $("panel").close() }, "Close")));
  $("panel").showModal();
  $("panel").scrollTop = 0;
}

function csv() {
  // A leading = + - @ would run as a formula in Excel, so it is neutralised.
  const cell = v => { v = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(v) && isNaN(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const lines = [["Game", "Creator", "Genre", "Players online", "1-day growth %", "7-day growth %", "Robux earnings per month, low", "Robux earnings per month, middle", "Robux earnings per month, high", "$ earnings per month, middle", "Earning rank", "Created", "Likes %", "Visits", "Link"],
    ...rows().map(g => [g.name, g.creator, g.genre, g.playing, g.d1, g.d7, ...g.rev, Math.round(g.rev[1] * D.usd), g.rank, g.created, g.likes, g.visits, `https://www.roblox.com/games/${g.place}`])];
  const a = el("a", { href: URL.createObjectURL(new Blob(["\ufeff" + lines.map(l => l.map(cell).join(",")).join("\r\n")], { type: "text/csv" })), download: `roblox-games-${D.time.slice(0, 10)}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

(async () => {
  try {
    const r = await fetch("data.json", { cache: "no-cache" });
    if (!r.ok) throw 0;
    D = await r.json();
  } catch {
    $("fresh").textContent = "No data yet";
    for (const n of [$("filters"), $("bar"), document.querySelector("table")]) n.hidden = true;
    $("empty").hidden = false;
    $("empty").textContent = "The first snapshot has not been collected. In your GitHub repository, open Actions, choose Track Roblox games, then Run workflow. Refresh this page when it finishes.";
    return;
  }
  D.cut ??= 0.3; D.usd ??= 0.0038;
  const chart = D.charts.find(c => /earning|gross/i.test(c)), now = Date.parse(D.time), hours = (Date.now() - now) / 36e5;
  for (const g of D.games) { g.age = g.created ? Math.floor((now - Date.parse(g.created)) / 864e5) : null; g.rank = chart ? g.charts[chart] ?? null : null; }
  growth = D.games.some(g => g.d7 != null) ? "d7" : D.games.some(g => g.d1 != null) ? "d1" : null;
  const when = hours < 1 ? "less than an hour ago" : hours < 48 ? `${Math.floor(hours)} hour${hours < 2 ? "" : "s"} ago` : `${Math.floor(hours / 24)} days ago`;
  $("fresh").textContent = `Updated ${when}.` + (hours > 12 ? " This is older than expected. Check the Actions tab on GitHub." : growth ? "" : " Growth figures appear after two days of tracking.");
  $("genre").append(...[...new Set(D.games.map(g => g.genre))].sort().map(x => el("option", { value: x }, x)));
  $("sort").append(...Object.entries(SORTS).filter(([k]) => (k !== "growth" || growth) && (k !== "rank" || chart)).map(([k, v]) => el("option", { value: k }, v[0])));
  for (const k of [...FIELDS, "sort", "saved"]) $(k).addEventListener("input", () => { shown = 50; draw(); });
  $("clear").onclick = () => { for (const k of FIELDS) $(k).value = ""; $("saved").checked = false; shown = 50; draw(); };
  $("csv").onclick = csv;
  $("more").onclick = () => { shown += 50; draw(); };
  $("panel").onclick = e => { if (e.target === $("panel")) $("panel").close(); };
  draw();
})();
