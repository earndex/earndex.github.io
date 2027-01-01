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
const pct = n => n == null ? "–" : (Math.round(n) > 0 ? "+" : "") + Math.round(n) + "%";
const date = s => s ? new Date(s + "T00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–";
const https = u => /^https:\/\//.test(u || "") ? u : null;
const ago = d => d == null ? "–" : d < 1 ? "Today" : d < 14 ? `${d} day${d > 1 ? "s" : ""} ago` : d < 60 ? `${Math.floor(d / 7)} weeks ago` : d < 730 ? `${Math.floor(d / 30.4)} months ago` : `${Math.floor(d / 365)} years ago`;

let D, growth = null, shown = 50, saved = new Set();
try { saved = new Set(JSON.parse(localStorage.getItem("saved") || "[]")); } catch {}
const readJson = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
let changedHere = () => {}, syncPanel = () => []; // filled in by sync.js
// The time of each choice is kept too, so that sync knows which one is newer.
const keepSaved = () => {
  const at = readJson("savedAt");
  for (const i of saved) if (!(at[i] > 0)) at[i] = Date.now();
  for (const i in at) if (at[i] > 0 && !saved.has(i)) at[i] = -Date.now();
  try { localStorage.setItem("saved", JSON.stringify([...saved])); localStorage.setItem("savedAt", JSON.stringify(at)); } catch {}
  changedHere(true);
};
// Saved games outside the tracked list are looked up when Saved only is ticked.
let extras = [];
async function loadExtras() {
  const known = new Set([...D.games, ...extras].map(g => g.id)), need = [...saved].filter(i => !known.has(i)).slice(0, 50);
  if (!need.length) return;
  try { extras.push(...(await fetchGames(need)).filter(g => g.live)); if ($("saved").checked && !live) draw(); } catch { say("Some saved games could not be looked up right now. Try again in a minute."); }
}

// label, value to sort by, 1 = smallest first
const SORTS = {
  players: ["Most players", g => g.playing, -1], growth: ["Fastest growing", g => growth && g[growth], -1], earn: ["Top earnings", g => g.rev[1], -1],
  rank: ["Earning rank", g => rankOf(g), 1], newest: ["Newest", g => g.age, 1], likes: ["Most liked", g => g.likes, -1],
};
const FIELDS = ["q", "genre", "country", "players", "earn", "age"];
// With a country chosen, ranks are for Robux spent by players in that country.
let places = null;
const inThe = n => /^(United|Neth|Phil)/.test(n) ? "the " + n : n;
const here = () => D.countries?.[$("country").value], rankOf = g => places ? places.get(g.id) ?? null : g.rank;
function setCountry() { const c = here(); places = c ? new Map(c.ids.map((id, i) => [String(id), i + 1])) : null; }
const between = (v, r) => { if (!r) return true; const [a, b] = r.split("-"); return v >= +a && (b === "" || v < +b); };

// Live lookup of any Roblox game. Browsers cannot ask Roblox directly, so this goes through RoTunnel or RoProxy,
// two free public relays. Only the name or game number typed is sent. When one is busy or down, the other is tried.
let live = null, lookup = 0;
const RELAYS = ["rotunnel.com", "roproxy.com"];
async function relay(host, path) {
  let error;
  for (const pause of [0, 0, 1500, 3000]) {
    if (pause) await new Promise(r => setTimeout(r, pause));
    const site = RELAYS[0];
    try {
      const r = await fetch(`https://${host}.${site}/${path}`, { credentials: "omit", signal: AbortSignal.timeout(8000) });
      if (r.ok) return await r.json();
      error = Error(r.status);
      if (r.status === 400 || r.status === 404) break; // the answer is no, so asking again will not help
    } catch (e) { error = e; }
    if (RELAYS[0] === site) RELAYS.push(RELAYS.shift()); // start with the other one from now on
  }
  throw error;
}
const linkId = t => (t.match(/roblox\.com\/(?:[a-z-]+\/)?games\/(\d+)/i) || t.match(/[?&]placeId=(\d+)/i) || t.match(/^(\d{6,})$/) || [])[1];

// The same sum as collector/build.py uses for a game outside Roblox's earning ranks.
const guess = (perDay, total) => {
  const m = D.model, week = Math.max(1, Math.min(perDay * 7, total)), pace = Math.max(1, Math.min(7, perDay * 7 / week)), v = week * 30 / 7, mid = m.cap * v / (v + m.half);
  return { rev: [mid / 4, mid, Math.min(mid * 4, m.cap)].map(x => Math.round(x * pace / D.usd)), pace };
};
async function fetchGames(ids, likes = {}) {
  const known = new Map(D.games.map(g => [g.id, g])), need = ids.filter(i => !known.has(i));
  if (need.length) {
    const list = need.join(",");
    const [info, icons] = await Promise.all([relay("games", `v1/games?universeIds=${list}`), relay("thumbnails", `v1/games/icons?universeIds=${list}&size=150x150&format=Png&returnPolicy=PlaceHolder`).catch(() => ({ data: [] }))]);
    const pic = Object.fromEntries((icons.data || []).map(i => [i.targetId, i.imageUrl]));
    for (const g of info.data || []) {
      const vpd = (g.playing || 0) * D.vpp, created = (g.created || "").slice(0, 10);
      known.set(String(g.id), { id: String(g.id), live: true, about: g.description || "", name: g.name || "Untitled", place: g.rootPlaceId, creator: g.creator?.name, genre: g.genre_l1 || "Not set", sub: g.genre_l2 || "", created, updated: (g.updated || "").slice(0, 10), icon: pic[g.id],
        playing: g.playing || 0, visits: g.visits || 0, fav: g.favoritedCount || 0, likes: likes[g.id] ?? null, d1: null, d7: null, vpd, hours: 0, measured: false, ...guess(vpd, g.visits || 0),
        charts: {}, rank: null, age: created ? Math.floor((Date.now() - Date.parse(created)) / 864e5) : null });
    }
  }
  return ids.map(i => known.get(i)).filter(Boolean);
}
const say = t => { $("msg").hidden = !t; $("msg").textContent = t || ""; };
async function run(job, waiting) {
  const mine = ++lookup;
  say(waiting);
  try { const t = await job(() => mine === lookup); if (mine === lookup) say(t); }
  catch { if (mine === lookup) say("Both lookup services are busy right now. Try again in a minute."); }
}
const openLink = place => run(async current => {
  const tracked = D.games.find(g => String(g.place) === place);
  if (tracked) { open(tracked); return ""; }
  const u = await relay("apis", `universes/v1/places/${place}/universe`);
  const [g] = u.universeId ? await fetchGames([String(u.universeId)]) : [];
  if (!g) return "No public game was found at that link. Check the link and try again.";
  if (current()) { live = [g]; draw(); open(g); }
  return "";
}, "Looking up that game");
const searchAll = text => run(async current => {
  const page = await relay("apis", `search-api/omni-search?${new URLSearchParams({ searchQuery: text, sessionId: crypto.randomUUID(), pageType: "all" })}`);
  const found = (page.searchResults || []).flatMap(x => x.contents || []).filter(x => x.universeId && !x.isSponsored).slice(0, 30);
  const likes = Object.fromEntries(found.map(x => { const n = (x.totalUpVotes || 0) + (x.totalDownVotes || 0); return [x.universeId, n >= 20 ? Math.round(x.totalUpVotes / n * 100) : null]; }));
  const games = found.length ? await fetchGames([...new Set(found.map(x => String(x.universeId)))], likes) : [];
  if (!games.length) return `Roblox has no games matching “${text}”.`;
  if (current()) { live = games; draw(); }
  return "";
}, "Searching all of Roblox");

function rows() {
  if (live) return live;
  const f = Object.fromEntries(FIELDS.map(k => [k, $(k).value.trim()])), q = linkId(f.q) || /roblox\.com/i.test(f.q) ? "" : f.q.toLowerCase(), [, val, dir] = SORTS[$("sort").value];
  return ($("saved").checked ? [...D.games, ...extras.filter(g => saved.has(g.id))] : D.games).filter(g => (!q || `${g.name} ${g.creator}`.toLowerCase().includes(q)) && (!f.genre || g.genre === f.genre) && (!places || places.has(g.id)) && between(g.playing, f.players) && between(g.rev[1], f.earn)
      && (!f.age || (g.age != null && g.age <= +f.age)) && (!$("saved").checked || saved.has(g.id)))
    .sort((a, b) => { const x = val(a), y = val(b); return x == null || y == null ? (x == null) - (y == null) || b.playing - a.playing : (x - y) * dir || b.playing - a.playing; });
}

const icon = g => https(g.icon) ? el("img", { src: g.icon, alt: "", loading: "lazy" }) : el("span", { class: "noimg" });
const trend = n => n == null ? "na" : n > 0 ? "up" : n < 0 ? "down" : "";
const usd = n => "$" + compact(n);

const span = g => `${usd(g.rev[0] * D.usd)} to ${usd(g.rev[2] * D.usd)}`;
const trust = g => g.rank ? "Fair" : g.live || g.pace >= 1.3 ? "Very rough" : "Rough";

// The estimate as three rows, then one sentence on how it works.
function explain(g) {
  const row = (k, v, c, how) => el("div", {}, el("dt", {}, k + " ", how ? el("small", {}, `(${how})`) : null), el("dd", { class: c }, v));
  const m = D.model, sure = g.measured ? "" : !g.hours ? " Rough, from the players online right now." : " Gets better after a full day of tracking.";
  return [
    el("dl", { class: "est" }, row("Visits a month", compact(g.vpd * 30), ""), row("Robux earned", robux(g.rev[1]), "robux", `after ${Math.round(D.cut * 100)}% cut`), row("In dollars", usd(g.rev[1] * D.usd), "usd", `1 Robux = $${D.usd}`)),
    el("p", { class: "note" }, `${trust(g)} estimate. Likely ${span(g)}.${g.rank ? "" : sure}`),
    el("p", { class: "note" }, g.rank ? `Based on its real earning rank on Roblox, #${g.rank}, and the payouts Roblox publishes.` : m.ranked ? g.pace >= 1.3 ? `Growing fast. Roblox ranks games on the last 7 days and this one is not in the top ${m.ranked} yet, so the figure is raised to match its pace today.` : `Not among Roblox's top ${m.ranked} earners, so it makes less than about ${usd(m.cap)}. Its visits decide how much less.` : "Based on its visits.")];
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

// A short summary from the creator's own description: skips update news, codes, controls and requests for likes.
const NOISE = /https?:|\.gg\b|@|#\w|\b(codes?|likes?|liking|favou?rit\w*|follow|subscribe|join (the|our|us|my)|community|discord|twitter|tiktok|youtube|updates?|updated|new|event|christmas|holiday|limited|credits?|inspired by|developed|created by|made by|premium|benefits|supports?|devices?|headphones|recommend\w*|graphics|disclaimer|warning|tags|thanks?|badge|award\w*|winner|current(ly)?|coming soon|notify|bugs?|version|admin|utc|played? on|controller|click|press|hold|tap|equip|scripted|old|ai generated|group|invite|controls?|name was)\b|^\W*\w{1,3}(\+\w)? (- |\()|(,.*){6}/i;
function summary(text, name) {
  const out = []; let size = 0;
  for (const line of (text || "").split(/[\r\n]+/)) {
    const clean = line.replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu, " ").replace(/\s+/g, " ").replace(/ ([,.!?])/g, "$1").replace(/^[\s\W]+(?=[\p{L}\d])/u, "").trim();
    for (let s of clean.split(/(?<=[.!?…])\s+/)) {
      s = s.replace(/[\s:|,–—-]+$/, "").replace(/!+/g, "!");
      const letters = s.replace(/[^\p{L}]/gu, ""), caps = letters.replace(/[^\p{Lu}]/gu, "").length / (letters.length || 1), words = s.split(" ").length;
      if (words < 3 || letters.length < 12 || caps > 0.5 || NOISE.test(s) || /:$/.test(clean) || (/^welcome to\b/i.test(s) && !/[,.] ?\S/.test(s) && s.length < 60) || s.toLowerCase() === (name || "").toLowerCase()) continue;
      if (size && size + s.length > 170) return out.join(" ");
      if (s.length > 220) s = s.slice(0, 200).replace(/\s+\S*$/, "") + "…";
      s = s[0].toUpperCase() + s.slice(1);
      out.push(/[.!?…"”)]$/.test(s) ? s : s + "."); size += s.length;
      if (size > 110 || out.length === 4) return out.join(" ");
    }
  }
  return out.join(" ");
}

// Screenshots and descriptions load only when a game is first opened.
const files = {}, load = name => files[name] ??= fetch(name).then(r => r.ok ? r.json() : {}).catch(() => ({}));
async function describe(g, line) {
  const text = summary(g.about ?? (await load("about.json"))[g.id], g.name);
  text ? line.textContent = text : line.remove();
}
async function pictures(g, box) {
  let urls = (await load("shots.json"))[g.id];
  if (!urls && g.live) urls = await relay("thumbnails", `v1/games/multiget/thumbnails?universeIds=${g.id}&countPerUniverse=3&defaults=true&size=768x432&format=Png&isCircular=false`).then(r => (r.data?.[0]?.thumbnails || []).map(t => t.imageUrl)).catch(() => []);
  urls = (urls || []).filter(https);
  if (!urls.length) { box.remove(); return; }
  const main = el("img", { class: "main", src: urls[0], alt: `Screenshot of ${g.name}` });
  box.replaceChildren(main);
  if (urls.length > 1) box.append(el("div", { class: "thumbs" }, ...urls.map((u, i) => {
    const b = el("button", { type: "button", "aria-label": `Show picture ${i + 1}`, "aria-pressed": String(!i), onclick: () => { main.src = u; for (const x of b.parentNode.children) x.setAttribute("aria-pressed", String(x === b)); } }, el("img", { src: u, alt: "" }));
    return b;
  })));
}

// A small coin beside every Robux amount.
const NS = "http://www.w3.org/2000/svg";
const svgEl = (t, a, txt) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); if (txt != null) n.textContent = txt; return n; };
function robux(n) {
  const coin = svgEl("svg", { viewBox: "0 0 15 20", class: "coin", role: "img", "aria-label": "Robux" });
  coin.append(svgEl("ellipse", { cx: 7.5, cy: 10, rx: 7.3, ry: 9.8, fill: "currentColor" }), svgEl("path", { d: "M4 10.5C4 7.6 5 5.4 6.8 4.4", fill: "none", stroke: "#fff", "stroke-width": 1.7, "stroke-linecap": "round", opacity: 0.85 }));
  return el("span", { class: "coins" }, coin, compact(n));
}

function draw() {
  const cols = ["Game", "Players online", ...(growth ? [growth === "d7" ? "7-day growth" : "1-day growth"] : []), "Robux earnings/mo (est.)", "$ earnings/mo (est.)", places ? "Rank in country" : "Earning rank", "Created", "Likes", "Note"];
  closeNote();
  $("head").replaceChildren(...cols.map(c => el("th", { scope: "col", class: c === "Likes" || c === "Earning rank" ? "opt" : "" }, c)));
  const list = rows();
  $("body").replaceChildren(...list.slice(0, shown).map(g => el("tr", { onclick: () => open(g) },
    el("td", {}, el("button", { type: "button", class: "game" }, icon(g), el("span", {}, el("span", { class: "n" }, g.name), el("span", { class: "s" }, g.genre)))),
    el("td", { class: "phone big", "data-l": "Players online" }, full(g.playing)),
    growth ? el("td", { class: `phone ${trend(g[growth])}`, "data-l": cols[2] }, pct(g[growth])) : null,
    el("td", { class: "phone", "data-l": "Robux earnings/mo (est.)" }, el("span", { class: "big robux" }, robux(g.rev[1]))),
    el("td", { class: "phone", "data-l": "$ earnings/mo (est.)" }, el("span", { class: "amount" }, el("span", { class: "big usd" }, usd(g.rev[1] * D.usd)), info(g)), el("span", { class: "range" }, span(g))),
    places && !live ? el("td", { class: "phone big", "data-l": "Rank in country" }, `#${rankOf(g)}`) : el("td", { class: "opt" + (g.rank ? "" : " na") }, g.rank ? `#${g.rank}` : D.model.ranked ? `Below ${D.model.ranked}` : "–"),
    el("td", { class: "phone", "data-l": "Created" }, ago(g.age)),
    el("td", { class: "opt" }, g.likes == null ? "–" : g.likes + "%"), noteCell(g))));
  let active = $("saved").checked;
  for (const k of FIELDS) { const on = $(k).value.trim() !== ""; $(k).classList.toggle("on", on); active ||= on; }
  $("clear").hidden = !active;
  if (live) $("clear").hidden = false;
  $("clear").textContent = live ? "Back to tracked games" : "Clear filters";
  $("where").hidden = !places || !!live;
  $("where").textContent = places ? `Ranked by Robux spent in ${inThe(here().name)} over the last 7 days, top ${places.size}. Players and earnings are worldwide.` : "";
  const text = $("q").value.trim();
  $("all").hidden = !!live || text.length < 2 || !!linkId(text);
  $("all").textContent = `Search all of Roblox for “${text.length > 24 ? text.slice(0, 24) + "…" : text}”`;
  $("count").textContent = `${full(list.length)} game${list.length === 1 ? "" : "s"}${live ? " found on Roblox" : ""}`;
  document.querySelector("table").hidden = !list.length;
  $("empty").hidden = !!list.length;
  $("empty").textContent = $("saved").checked && !saved.size ? "No saved games yet. Open a game and choose Save." : text ? "None of the tracked games match. Choose Search all of Roblox to look further." : "No games match these filters. Try widening one of them.";
  $("more").hidden = list.length <= shown;
}

// Growth chart. Every point is a reading taken from Roblox. Session length is not published, so it is worked out
// from two readings: average players online / visits arriving per minute.
const minutes = v => v < 10 ? `${v.toFixed(1)} min` : v < 90 ? `${Math.round(v)} min` : `${(v / 60).toFixed(1)} h`;
const short = n => new Intl.NumberFormat("en", { notation: "compact", maximumSignificantDigits: 4 }).format(n);
const VIEWS = {
  players: { tab: "Players online", show: v => full(Math.round(v)), axis: short },
  session: { tab: "Average session", show: minutes, axis: v => v < 90 ? `${+v.toFixed(1)} min` : `${+(v / 60).toFixed(1)} h`, note: "Roblox does not publish session time. This is worked out from players online and new visits, so treat it as a close estimate." },
  visits: { tab: "Visits an hour", show: v => full(Math.round(v)), axis: short },
};
const SPANS = [["24h", 1440, "24 hours"], ["7d", 10080, "7 days"], ["30d", 43200, "30 days"], ["all", Infinity, "All"]];
function measure(history, view) {
  if (view === "players") return history.map(p => [p[0], p[1]]);
  const out = []; let from = 0, online = 0; // online = players x minutes since the last measured point
  for (let i = 1; i < history.length; i++) {
    online += (history[i][1] + history[i - 1][1]) / 2 * (history[i][0] - history[i - 1][0]);
    const mins = history[i][0] - history[from][0], came = history[i][2] - history[from][2];
    if (mins < 50 || came < 30) continue; // too short or too quiet to measure fairly
    out.push([history[i][0], view === "visits" ? came / mins * 60 : online / came]);
    from = i; online = 0;
  }
  return out;
}
const average = l => l.reduce((s, p) => s + p[1], 0) / l.length;
// Whole days are compared, so the daily rise and fall in players never looks like growth.
function growthOf(pts) {
  const a = pts[0][0], b = pts.at(-1)[0];
  if (b - a < 2880) return null;
  const old = average(pts.filter(p => p[0] <= a + 1440)), now = average(pts.filter(p => p[0] > b - 1440));
  return old ? (now / old - 1) * 100 : null;
}
// Round numbers for the scale. It starts at zero unless the line would be squashed flat.
function scale(pts) {
  const v = pts.map(p => p[1]), max = Math.max(...v), min = Math.min(...v), base = min > max * 0.6 ? Math.max(0, min - Math.max(max - min, max * 0.1) * 0.3) : 0;
  const raw = (max - base) / 4 || 1, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find(s => s * mag >= raw) * mag, lo = Math.floor(base / step) * step, ticks = [];
  for (let t = lo; t < max + step; t += step) ticks.push(+t.toPrecision(12));
  return ticks;
}
function lineChart(pts, v) {
  const phone = innerWidth < 640, W = phone ? 340 : 580, H = phone ? 210 : 250, B = 28, T = 10, R = 12, ticks = scale(pts), L = 14 + Math.max(...ticks.map(t => v.axis(t).length)) * 7.5;
  const t0 = pts[0][0], t1 = pts.at(-1)[0], y0 = ticks[0], y1 = ticks.at(-1), x = t => L + (t - t0) / (t1 - t0) * (W - L - R), y = n => T + (1 - (n - y0) / (y1 - y0)) * (H - T - B);
  const text = (t, o) => new Date(t * 6e4).toLocaleString("en-GB", o), clock = { hour: "numeric", minute: "2-digit", hour12: true }, day = { day: "numeric", month: "short" };
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${v.tab}, from ${v.show(pts[0][1])} on ${text(t0, { ...day, ...clock })} to ${v.show(pts.at(-1)[1])} on ${text(t1, { ...day, ...clock })}` });
  for (const n of ticks) svg.append(svgEl("line", { x1: L, x2: W - R, y1: y(n), y2: y(n), class: "grid" }), svgEl("text", { x: L - 10, y: y(n) + 4, "text-anchor": "end" }, v.axis(n)));
  const n = phone ? 2 : 4;
  let last = "";
  for (let i = 0; i <= n; i++) {
    const t = t0 + (t1 - t0) * i / n, label = text(t, t1 - t0 < 2880 ? clock : day);
    if (label !== last) svg.append(svgEl("text", { x: x(t), y: H - 6, "text-anchor": i === 0 ? "start" : i === n ? "end" : "middle" }, label));
    last = label;
  }
  const line = pts.map(p => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`);
  if (!y0) svg.append(svgEl("path", { d: `M${line[0]}L${line.join("L")}L${x(t1)},${y(0)}L${x(t0)},${y(0)}Z`, class: "area" }));
  svg.append(svgEl("polyline", { points: line.join(" "), class: "line" }));
  if (pts.length <= 12) for (const p of pts) svg.append(svgEl("circle", { cx: x(p[0]), cy: y(p[1]), r: 2.5, fill: "var(--blue)" }));
  const guide = svgEl("line", { y1: T, y2: H - B, class: "guide", visibility: "hidden" }), dot = svgEl("circle", { r: 5, class: "dot" });
  svg.append(guide, dot);
  const mark = el("div", { class: "tip", hidden: "" }), box = el("div", { class: "chart" }, svg, mark);
  const put = p => { dot.setAttribute("cx", x(p[0])); dot.setAttribute("cy", y(p[1])); guide.setAttribute("x1", x(p[0])); guide.setAttribute("x2", x(p[0])); };
  put(pts.at(-1));
  box.onpointermove = box.onpointerdown = e => {
    const r = svg.getBoundingClientRect(), at = (e.clientX - r.left) / r.width * W, p = pts.reduce((a, b) => Math.abs(x(b[0]) - at) < Math.abs(x(a[0]) - at) ? b : a);
    put(p); guide.setAttribute("visibility", "visible"); mark.hidden = false;
    mark.replaceChildren(el("b", {}, v.show(p[1])), el("span", {}, text(p[0], { ...day, ...clock })));
    const half = mark.offsetWidth / 2, px = x(p[0]) / W * r.width, py = y(p[1]) / H * r.height, tall = mark.offsetHeight;
    mark.style.left = Math.max(half, Math.min(r.width - half, px)) + "px"; mark.style.top = (py - tall - 14 < 0 ? py + 14 : py - tall - 14) + "px";
  };
  box.onpointerleave = () => { mark.hidden = true; guide.setAttribute("visibility", "hidden"); put(pts.at(-1)); };
  return box;
}
async function growthChart(g, box) {
  const head = el("h3", {}, "Growth over time"), plain = t => box.replaceChildren(head, el("p", { class: "note" }, t));
  if (g.live) return plain("This game is not in the tracked list, so there is no history for it.");
  const history = await load(`history/${g.id}.json`);
  if (!Array.isArray(history) || history.length < 2) return plain("The chart starts after the next update.");
  const age = history.at(-1)[0] - history[0][0], keys = Object.keys(VIEWS), all = Object.fromEntries(keys.map(k => [k, measure(history, k)]));
  const spans = SPANS.filter(([, m], i) => m === Infinity ? age > 1440 : age > m); // a range appears once there is more history than it shows
  let view = "players", span = spans.length ? spans.at(-1)[1] : Infinity;
  const body = el("div"), cut = k => all[k].filter(p => p[0] >= history.at(-1)[0] - span);
  const cards = keys.map(k => el("button", { type: "button", onclick: () => { view = k; paint(); } }));
  const picks = spans.map(([, m, label]) => el("button", { type: "button", onclick: () => { span = m; paint(); } }, label));
  function paint() {
    keys.forEach((k, i) => {
      const pts = cut(k), up = pts.length > 1 ? growthOf(pts) : null;
      cards[i].setAttribute("aria-pressed", String(k === view));
      cards[i].replaceChildren(el("span", {}, VIEWS[k].tab), el("b", {}, pts.length ? VIEWS[k].show(pts.at(-1)[1]) : "–"), ...(up == null ? [] : [el("i", { class: trend(Math.round(up)) }, pct(up))]));
    });
    picks.forEach((b, i) => b.setAttribute("aria-pressed", String(spans[i][1] === span)));
    const pts = cut(view), v = VIEWS[view];
    if (pts.length < 2) return body.replaceChildren(el("p", { class: "note" }, "Not enough readings yet. This fills in over the next few hours."));
    const val = pts.map(p => p[1]), stat = (k, n) => el("span", {}, k + " ", el("b", {}, v.show(n)));
    const from = new Date((history[0][0] + 2880) * 6e4).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    body.replaceChildren(lineChart(pts, v), el("p", { class: "stats" }, stat("Highest", Math.max(...val)), stat("Average", average(pts)), stat("Lowest", Math.min(...val))),
      ...[v.note, age < 2880 ? `Tracking is new for this game. Growth percentages start on ${from}.` : ""].filter(Boolean).map(t => el("p", { class: "note" }, t)));
  }
  box.replaceChildren(el("div", { class: "ghead" }, head, picks.length > 1 ? el("div", { class: "spans" }, ...picks) : null), el("div", { class: "cards" }, ...cards), body);
  paint();
}

function open(g) {
  hideTip();
  const shotBox = el("div", { class: "shots" });
  pictures(g, shotBox);
  const line = el("p", { class: "about" });
  describe(g, line);
  const best = Object.values(D.countries || {}).map(v => ({ name: v.name, at: v.ids.indexOf(+g.id) + 1 })).filter(b => b.at).sort((a, b) => a.at - b.at).slice(0, 4);
  const growthBox = el("div", { class: "growth" });
  growthChart(g, growthBox);
  const fact = (k, v) => el("div", {}, el("dt", {}, k), el("dd", {}, v)), label = () => saved.has(g.id) ? "Remove from saved" : "Save";
  const save = el("button", { type: "button", onclick: () => { saved.has(g.id) ? saved.delete(g.id) : saved.add(g.id); keepSaved(); save.textContent = label(); draw(); } }, label());
  $("pbody").replaceChildren(...[
    el("div", { class: "ptop" }, icon(g), el("div", {}, el("h2", { id: "pname" }, g.name), el("p", {}, `By ${g.creator || "unknown creator"}`), el("p", {}, g.genre + (g.sub ? `, ${g.sub}` : "")))),
    line, shotBox,
    el("div", { class: "money" }, el("h3", {}, "Estimated monthly earnings"), ...explain(g)),
    el("dl", {}, fact("Players online", full(g.playing)), fact("Total visits", compact(g.visits)), fact("Likes", g.likes == null ? "–" : g.likes + "%"), fact("Favorites", compact(g.fav)), fact("Created", date(g.created)), fact("Last updated", date(g.updated)), fact("Earning rank", g.rank ? `#${g.rank} on Roblox` : D.model.ranked ? `Below top ${D.model.ranked}` : "Not ranked"), fact("7-day growth", pct(g.d7))),
    best.length ? el("p", { class: "note best" }, `Ranks highest for spending in ${best.map(b => `${inThe(b.name)} #${b.at}`).join(", ")}.`) : null,
    growthBox,
    el("div", { class: "acts" }, g.place ? el("a", { href: `https://www.roblox.com/games/${+g.place}`, target: "_blank", rel: "noopener" }, "Open on Roblox") : null, save, el("button", { type: "button", class: "close", onclick: () => $("panel").close() }, "Close"))].filter(Boolean));
  $("panel").showModal();
  $("panel").scrollTop = 0;
}

function csv() {
  // A leading = + - @ would run as a formula in Excel, so it is neutralised.
  const cell = v => { v = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(v) && isNaN(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const lines = [["Game", "Creator", "Genre", "Players online", "1-day growth %", "7-day growth %", "Robux earnings per month, low", "Robux earnings per month, middle", "Robux earnings per month, high", "$ earnings per month, middle", places ? `Rank in ${here().name}` : "Earning rank", "Created", "Likes %", "Visits", "Link"],
    ...rows().map(g => [g.name, g.creator, g.genre, g.playing, g.d1, g.d7, ...g.rev, Math.round(g.rev[1] * D.usd), rankOf(g), g.created, g.likes, g.visits, `https://www.roblox.com/games/${g.place}`])];
  const a = el("a", { href: URL.createObjectURL(new Blob(["\ufeff" + lines.map(l => l.map(cell).join(",")).join("\r\n")], { type: "text/csv" })), download: `earndex-${D.time.slice(0, 10)}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// DevEx calculator. Works even when no game data has loaded.
let lastBox = "crobux";
function convert(from) {
  lastBox = from;
  const cut = D?.cut ?? 0.3, standard = D?.usd ?? 0.0038, rate = $("crate").value === "standard" ? standard : +$("crate").value, keep = $("ckind").value === "spent" ? 1 - cut : 1;
  $("crate").options[0].textContent = `$${standard}, standard`;
  const raw = $(from).value.replace(/[^\d.]/g, ""), n = parseFloat(raw), other = from === "crobux" ? "cusd" : "crobux";
  if (!isFinite(n)) { $(other).value = ""; $("cnote").textContent = ""; return; }
  const robux = from === "crobux" ? n : n / rate / keep, dollars = robux * keep * rate, mine = robux * keep;
  if (from === "crobux") $("cusd").value = dollars.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  else $("crobux").value = full(Math.ceil(robux - 1e-6));
  $("cnote").textContent = (keep < 1 ? `Roblox keeps ${Math.round(cut * 100)}%, so you receive ${full(Math.floor(mine + 1e-6))} Robux. ` : "") + (mine < 30000 - 1e-6 ? "Roblox only allows cash-outs of 30,000 Robux or more. " : "") + "Before tax.";
}
for (const id of ["crobux", "cusd"]) {
  $(id).addEventListener("input", () => convert(id));
  $(id).addEventListener("blur", () => { const n = parseFloat($(id).value.replace(/[^\d.]/g, "")); if (isFinite(n)) $(id).value = n.toLocaleString("en-US", { maximumFractionDigits: 2 }); });
}
for (const id of ["ckind", "crate"]) $(id).addEventListener("input", () => convert(lastBox));
$("calcopen").onclick = () => { if (!$("crobux").value) $("crobux").value = "1,000,000"; convert(lastBox); $("calc").showModal(); $("crobux").select(); };
$("calcclose").onclick = () => $("calc").close();
$("calc").onclick = e => { if (e.target === $("calc")) $("calc").close(); };

$("filters").onsubmit = e => e.preventDefault();

(async () => {
  try {
    const r = await fetch("data.json", { cache: "no-cache" });
    if (!r.ok) throw 0;
    const data = await r.json();
    if (document.readyState === "loading") await new Promise(r => addEventListener("DOMContentLoaded", r, { once: true })); // notes.js must be ready first
    D = data; // set last, because notes.js and sync.js draw the list as soon as D exists
  } catch {
    $("fresh").textContent = "No data yet";
    for (const n of [$("filters"), $("bar"), document.querySelector("table")]) n.hidden = true;
    $("empty").hidden = false;
    $("empty").textContent = "The first snapshot has not been collected. In your GitHub repository, open Actions, choose Track Roblox games, then Run workflow. Refresh this page when it finishes.";
    return;
  }
  
  const chart = D.charts.find(c => /earning|gross/i.test(c)), now = Date.parse(D.time), hours = (Date.now() - now) / 36e5;
  for (const g of D.games) { g.age = g.created ? Math.floor((now - Date.parse(g.created)) / 864e5) : null; }
  growth = D.games.some(g => g.d7 != null) ? "d7" : D.games.some(g => g.d1 != null) ? "d1" : null;
  const when = hours < 1 ? "less than an hour ago" : hours < 48 ? `${Math.floor(hours)} hour${hours < 2 ? "" : "s"} ago` : `${Math.floor(hours / 24)} days ago`;
  $("fresh").textContent = `Updated ${when}.` + (hours > 12 ? " This is older than expected. Check the Actions tab on GitHub." : growth ? "" : " Growth figures appear after two days of tracking.");
  $("genre").append(...[...new Set(D.games.map(g => g.genre))].sort().map(x => el("option", { value: x }, x)));
  $("sort").append(...Object.entries(SORTS).filter(([k]) => (k !== "growth" || growth) && (k !== "rank" || chart)).map(([k, v]) => el("option", { value: k }, v[0])));
  $("country").append(...Object.entries(D.countries || {}).map(([k, v]) => el("option", { value: k }, v.name)));
  $("country").parentNode.hidden = !Object.keys(D.countries || {}).length;
  $("country").addEventListener("input", () => { setCountry(); if (places) $("sort").value = "rank"; });
  for (const k of [...FIELDS, "sort", "saved"]) $(k).addEventListener("input", () => { live = null; lookup++; say(""); shown = 50; draw(); });
  $("saved").addEventListener("input", () => { if ($("saved").checked) loadExtras(); });
  $("q").addEventListener("input", () => {
    const t = $("q").value.trim(), id = linkId(t);
    if (id && t.length > 5) openLink(id);
    else if (/roblox\.com\/share/i.test(t)) say("Share links hide the game number. Open the game in your browser, then copy the address from the top.");
  });
  $("q").addEventListener("keydown", e => { const t = $("q").value.trim(); if (e.key !== "Enter") return; e.preventDefault(); const id = linkId(t); if (id) openLink(id); else if (t.length > 1) searchAll(t); });
  $("all").onclick = () => searchAll($("q").value.trim());
  $("clear").onclick = () => {
    live = null; lookup++; say(""); for (const k of FIELDS) $(k).value = ""; setCountry(); $("saved").checked = false; shown = 50; draw(); };
  $("csv").onclick = csv;
  $("more").onclick = () => { shown += 50; draw(); };
  $("panel").onclick = e => { if (e.target === $("panel")) $("panel").close(); };
  draw();
})();
