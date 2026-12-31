"use strict";
const $ = id => document.getElementById(id);
// All text from Roblox goes through textContent, so a game name can never run as code.
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === "class" ? n.className = v : k.startsWith("on") ? n[k] = v : v != null && n.setAttribute(k, v);
  n.append(...kids.filter(k => k != null));
  return n;
}
const compact = n => n == null ? "–" : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const full = n => new Intl.NumberFormat("en").format(n);
const pct = n => n == null ? "–" : (n > 0 ? "+" : "") + (Math.abs(n) >= 100 ? full(Math.round(n)) : n) + "%";
const date = s => s ? new Date(s + "T00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–";
const https = u => /^https:\/\//.test(u || "") ? u : null;

let D, view = "all", sort = { key: "playing", dir: -1 }, shown = 100;
let saved = new Set();
try { saved = new Set(JSON.parse(localStorage.getItem("saved") || "[]")); } catch {}
const chartNamed = re => D.charts.find(c => re.test(c));

const VIEWS = {
  all: ["All games", () => "Every game tracked. Select a column heading to sort, or a game for its history.", () => true, "playing"],
  rising: ["New and rising", () => "Created in the last 60 days with at least 50 players online, fastest growing first. Growth needs two days of data, so new games fill in over time.", g => g.age <= 60 && g.playing >= 50, "d1"],
  earning: ["Top earning", () => { const c = chartNamed(/earning|gross/i); return c ? `Games on Roblox's own “${c}” chart, in Roblox's order. This is the strongest public signal of real earnings.` : "Roblox did not return an earnings chart in the latest snapshot."; }, g => g.earnRank != null, "earnRank"],
  target: ["Small, on target", () => `2,000 players or fewer, with a middle estimate of at least ${full(D.target)} Robux a month. Realistic models for a small team.`, g => g.playing <= 2000 && g.rev[1] >= D.target, "d7"],
  saved: ["Saved", () => "Games you saved in this browser.", g => saved.has(g.id), "playing"],
};
const COLS = [
  ["name", "Game", 1], ["playing", "Players now"], ["d1", "1 day"], ["d7", "7 days"], ["rev", "Robux a month, estimated"],
  ["earnRank", "Earning rank", 1], ["age", "Created", 1], ["likes", "Likes"], ["visits", "Visits"], ["genre", "Genre", 1],
];

function rows() {
  const q = $("q").value.trim().toLowerCase(), genre = $("genre").value, lo = +$("min").value || 0, hi = $("max").value === "" ? Infinity : +$("max").value, age = +$("age").value || Infinity;
  const val = g => sort.key === "rev" ? g.rev[1] : sort.key === "name" ? g.name.toLowerCase() : g[sort.key];
  return D.games.filter(g => VIEWS[view][2](g) && g.playing >= lo && g.playing <= hi && (age === Infinity || g.age <= age) && (!genre || g.genre === genre) && (!q || (g.name + " " + g.creator).toLowerCase().includes(q)))
    .sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null || y == null) return (x == null) - (y == null) || b.playing - a.playing;
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || b.playing - a.playing;
    });
}

// Shared log scale: 1K to 10B Robux a month.
const pos = n => Math.max(0, Math.min(100, (Math.log10(Math.max(n, 1)) - 3) / 7 * 100));
function range(rev) {
  const [a, m, b] = rev.map(pos);
  return el("div", { class: "range", title: `${full(rev[0])} to ${full(rev[2])} Robux a month` },
    el("i", { class: "b", style: `left:${a}%;width:${Math.max(b - a, 2)}%` }), el("i", { class: "t", style: `left:${pos(D.target)}%` }), el("i", { class: "m", style: `left:${m}%` }));
}
const trend = n => el("td", { class: n == null ? "na" : n > 0 ? "up" : n < 0 ? "down" : "" }, pct(n));
const icon = g => https(g.icon) ? el("img", { src: g.icon, alt: "", loading: "lazy" }) : el("span", { class: "noimg" });

function draw() {
  for (const b of $("views").children) b.setAttribute("aria-pressed", b.dataset.v === view);
  $("hint").textContent = VIEWS[view][1]();
  $("head").replaceChildren(...COLS.map(([k, label, asc]) => {
    const on = sort.key === k;
    const th = el("th", { scope: "col", "aria-sort": on ? (sort.dir > 0 ? "ascending" : "descending") : "none" },
      el("button", { type: "button", onclick: () => { sort = { key: k, dir: on ? -sort.dir : asc ? 1 : -1 }; draw(); } }, label + (on ? (sort.dir > 0 ? " ▲" : " ▼") : "")));
    if (k === "rev") th.append(el("div", { class: "key" }, el("i"), `Your target, ${compact(D.target)}`));
    return th;
  }));
  const list = rows();
  $("body").replaceChildren(...list.slice(0, shown).map(g => el("tr", {},
    el("td", {}, el("button", { type: "button", class: "game", onclick: () => open(g) }, icon(g), el("span", {}, el("span", { class: "n" }, g.name), el("span", { class: "c" }, g.creator || "Unknown creator")))),
    el("td", {}, full(g.playing)), trend(g.d1), trend(g.d7),
    el("td", {}, el("div", { class: "revcell" }, el("span", {}, (g.measured ? "" : "~") + compact(g.rev[1])), range(g.rev))),
    el("td", {}, g.earnRank ?? "–"), el("td", {}, date(g.created)), el("td", {}, g.likes == null ? "–" : g.likes + "%"), el("td", {}, compact(g.visits)), el("td", {}, g.genre))));
  document.querySelector(".scroll").hidden = !list.length;
  $("empty").hidden = !!list.length;
  $("empty").textContent = view === "saved" && !saved.size ? "Nothing saved yet. Open a game and choose Save game." : "No games match. Try clearing the filters or choosing All games.";
  $("more").hidden = list.length <= shown;
}

function lineChart(g) {
  if (g.series.length < 2) return el("p", { class: "na" }, "The chart appears after two days of tracking.");
  const W = 620, H = 190, L = 48, B = 24, T = 12, top = Math.max(...g.series, 1) * 1.08;
  const x = i => L + i / (g.series.length - 1) * (W - L - 10), y = v => T + (1 - v / top) * (H - T - B);
  const ns = "http://www.w3.org/2000/svg", s = (t, a, txt) => { const n = document.createElementNS(ns, t); for (const k in a) n.setAttribute(k, a[k]); if (txt != null) n.textContent = txt; return n; };
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Average players per day, from ${full(g.series[0])} to ${full(g.series.at(-1))}` });
  for (const f of [0, .5, 1]) { const v = top / 1.08 * f; svg.append(s("line", { x1: L, x2: W - 10, y1: y(v), y2: y(v), stroke: "var(--line)" }), s("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end" }, compact(Math.round(v)))); }
  svg.append(s("text", { x: L, y: H - 4 }, date(g.days[0])), s("text", { x: W - 10, y: H - 4, "text-anchor": "end" }, date(g.days.at(-1))));
  svg.append(s("polyline", { points: g.series.map((v, i) => x(i) + "," + y(v)).join(" "), fill: "none", stroke: "var(--blue)", "stroke-width": 2, "stroke-linejoin": "round" }));
  const dot = s("circle", { r: 5, fill: "var(--blue)", stroke: "var(--sheet)", "stroke-width": 2, visibility: "hidden" }); svg.append(dot);
  const tip = el("div", { class: "tip", hidden: "" }), box = el("div", { class: "chart" }, svg, tip);
  box.onpointermove = e => {
    const r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(g.series.length - 1, Math.round(((e.clientX - r.left) / r.width * W - L) / (W - L - 10) * (g.series.length - 1))));
    dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(g.series[i])); dot.setAttribute("visibility", "visible");
    tip.hidden = false; tip.textContent = `${date(g.days[i])}: ${full(g.series[i])}`; tip.style.left = Math.max(14, Math.min(84, x(i) / W * 100)) + "%";
  };
  box.onpointerleave = () => { tip.hidden = true; dot.setAttribute("visibility", "hidden"); };
  return box;
}

function open(g) {
  const fact = (k, v) => el("div", {}, el("dt", {}, k), el("dd", {}, v));
  const save = el("button", { type: "button", onclick: () => { saved.has(g.id) ? saved.delete(g.id) : saved.add(g.id); try { localStorage.setItem("saved", JSON.stringify([...saved])); } catch {} save.textContent = saved.has(g.id) ? "Remove from saved" : "Save game"; draw(); } }, saved.has(g.id) ? "Remove from saved" : "Save game");
  const charts = Object.entries(g.charts).sort((a, b) => a[1] - b[1]);
  $("pbody").replaceChildren(
    el("div", { class: "ptop" }, icon(g), el("div", {}, el("h2", { id: "pname" }, g.name), el("p", {}, `By ${g.creator || "unknown creator"}, ${g.genre}${g.sub ? ` (${g.sub})` : ""}`)), el("button", { type: "button", onclick: () => $("panel").close() }, "Close")),
    el("dl", { class: "facts" }, fact("Players now", full(g.playing)), fact("Change in 7 days", pct(g.d7)), fact("Visits a day", (g.measured ? "" : "~") + compact(g.vpd)), fact("Total visits", compact(g.visits)), fact("Favorites", compact(g.fav)), fact("Likes", g.likes == null ? "–" : g.likes + "%"), fact("Created", date(g.created)), fact("Last updated", date(g.updated))),
    el("h3", {}, "Average players each day"), lineChart(g),
    el("h3", {}, "Estimated Robux a month"),
    el("p", {}, `${compact(g.rev[0])} to ${compact(g.rev[2])}, middle ${compact(g.rev[1])}. ${g.measured ? "Based on measured visits." : "Rough: based on players online until a day of visits is recorded."}`),
    ...(charts.length ? [el("h3", {}, "Roblox chart positions"), el("p", {}, charts.map(([c, r]) => `${c} #${r}`).join(", "))] : []),
    el("div", { class: "acts" }, g.place ? el("a", { href: `https://www.roblox.com/games/${+g.place}`, target: "_blank", rel: "noopener" }, "Open on Roblox") : null, save));
  $("panel").showModal();
}

function csv() {
  // A leading = + - @ would run as a formula in Excel, so it is neutralised.
  const cell = v => { v = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(v) && isNaN(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const lines = [["Game", "Creator", "Genre", "Players now", "1 day %", "7 days %", "Robux/month low", "Robux/month middle", "Robux/month high", "Earning rank", "Created", "Likes %", "Visits", "Link"],
    ...rows().map(g => [g.name, g.creator, g.genre, g.playing, g.d1, g.d7, ...g.rev, g.earnRank, g.created, g.likes, g.visits, `https://www.roblox.com/games/${g.place}`])];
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
    $("empty").hidden = false; $("filters").hidden = true; document.querySelector(".scroll").hidden = true;
    $("empty").textContent = "The first snapshot has not been collected. In your GitHub repository, open Actions, choose Track Roblox games, then Run workflow. Refresh this page when it finishes.";
    return;
  }
  const earn = chartNamed(/earning|gross/i), now = Date.parse(D.time);
  for (const g of D.games) { g.age = g.created ? Math.floor((now - Date.parse(g.created)) / 864e5) : null; g.earnRank = earn ? g.charts[earn] : null; if (g.age == null) g.age = Infinity; }
  const hours = (Date.now() - now) / 36e5;
  $("fresh").textContent = `${full(D.games.length)} games, updated ${new Date(now).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}. Tracking since ${date(D.since)}.` + (hours > 12 ? " This data is old. Check the Actions tab on GitHub." : "");
  $("genre").append(...[...new Set(D.games.map(g => g.genre))].sort().map(x => el("option", { value: x }, x)));
  $("views").append(...Object.entries(VIEWS).map(([k, v]) => { const b = el("button", { type: "button", onclick: () => { view = k; shown = 100; sort = { key: v[3], dir: v[3] === "earnRank" ? 1 : -1 }; draw(); } }, v[0]); b.dataset.v = k; return b; }));
  for (const i of ["q", "genre", "min", "max", "age"]) $(i).addEventListener("input", () => { shown = 100; draw(); });
  $("clear").onclick = () => { $("filters").reset(); draw(); };
  $("csv").onclick = csv;
  $("more").onclick = () => { shown += 100; draw(); };
  $("panel").onclick = e => { if (e.target === $("panel")) $("panel").close(); };
  draw();
})();
