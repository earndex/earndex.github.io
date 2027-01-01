"use strict";
// Personal notes. They are stored only in this browser (localStorage), never sent anywhere, and can be saved to a file.
// A group name, then its questions: [question, hint]. Each note keeps its own copy, so changing these never alters old notes.
const TEMPLATES = {
  study: { name: "Game study", about: "Take a game apart: what works, what is missing, what you would do better", groups: {
    "First look": [["In one sentence, what do you do in this game?"], ["What do the title and thumbnail promise? Is it true?"], ["What happens in the first minute?", "Note anything that confused you"]],
    "How it plays": [["What is the one action players repeat? Does it feel good?"], ["What is the loop?", "Do this, get that, upgrade, repeat"], ["Which number goes up, and how long does each upgrade take?", "Time the first three upgrades"], ["Where is the luck or surprise?"]],
    "Why players stay": [["Why would someone come back tomorrow?"], ["How do players help, race or annoy each other?"]],
    "How it earns": [["What does it sell, and for how many Robux?"], ["When did you feel like paying, and why?"]],
    "What is missing": [["Where did you get bored or want to leave?", "Write how many minutes in"], ["What do players complain about?", "Check comments, YouTube and the game's community"], ["What is missing that players would want?"], ["What do similar games do better?"]],
    "Your version": [["What should you keep, because it works?"], ["What can you improve?"], ["What is your one new twist?"], ["What is the smallest version you could build first?"]] } },
  idea: { name: "Game idea", about: "Plan your own game before building it", groups: {
    "The game": [["What is the game in one sentence?"], ["What is the one action players repeat?"], ["What is familiar, and what is new?"]],
    "Playing it": [["What happens in the first five minutes?"], ["Which number goes up?"], ["Where is the luck or surprise?"], ["Why would someone come back tomorrow?"]],
    "Earning and being found": [["What will it sell, and what problem does each item fix?"], ["What is on the thumbnail?"]],
    "Building it": [["What is the smallest version you could test?"], ["What could make it fail?"]] } },
  video: { name: "Video research", about: "Keep the video link on top and short notes below", link: true, groups: { "": [["Main idea"], ["Notes"], ["What to use"], ["What to double-check"]] } },
  game: { name: "Game note", hidden: true, about: "", groups: { "": [["Notes"]] } }, // written from a row in the games list
  blank: { name: "Blank note", about: "An empty page", groups: { "": [["Notes"]] } },
};
const VERDICTS = ["Not decided", "Build it", "Maybe", "Skip"];
const text = (v, max = 100000) => typeof v === "string" ? v.slice(0, max) : "";

// Storage: one entry per note, so two open tabs never overwrite each other's notes.
const KEY = "note:";
const notes = new Map();
function clean(n) { // also used on backup files, which could contain anything
  if (!n || typeof n !== "object" || !/^[\w-]{1,60}$/.test(n.id) || !Array.isArray(n.fields)) return null;
  const g = n.game && typeof n.game === "object" ? n.game : null, num = v => Number.isFinite(v) ? v : null;
  return { id: n.id, kind: Object.hasOwn(TEMPLATES, n.kind) ? n.kind : "blank", title: text(n.title, 300), link: text(n.link, 1000), verdict: VERDICTS.includes(n.verdict) ? n.verdict : VERDICTS[0], made: num(n.made) || Date.now(), edited: num(n.edited) || Date.now(),
    game: g && /^\d+$/.test(g.id) ? { id: g.id, name: text(g.name, 300), place: num(g.place), icon: https(g.icon), playing: num(g.playing), rank: num(g.rank), robux: num(g.robux), dollars: num(g.dollars), created: text(g.created, 10), at: num(g.at) } : null,
    fields: n.fields.slice(0, 200).filter(f => f && typeof f === "object").map(f => ({ group: text(f.group, 200), q: text(f.q, 500), hint: text(f.hint, 300), a: text(f.a), own: !!f.own })) };
}
function readAll() {
  notes.clear();
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(KEY)) { try { const n = clean(JSON.parse(localStorage.getItem(k))); if (n) notes.set(n.id, n); } catch {} } } catch {}
}
function store(n) {
  try { localStorage.setItem(KEY + n.id, JSON.stringify(n)); notes.set(n.id, n); return true; } catch { return false; }
}
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };

const answered = n => n.fields.filter(f => f.a.trim()).length;
const titleOf = n => n.title.trim() || n.game?.name || "Untitled";
const when = t => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const snapshot = g => ({ id: g.id, name: g.name, place: +g.place || null, icon: https(g.icon), playing: g.playing, rank: g.rank, robux: g.rev[1], dollars: Math.round(g.rev[1] * D.usd), created: g.created, at: Date.now() });
const blankNote = (kind, g) => ({ id: crypto.randomUUID(), kind, title: g ? g.name : "", link: "", verdict: VERDICTS[0], made: Date.now(), edited: Date.now(), game: g ? snapshot(g) : null,
    fields: Object.entries(TEMPLATES[kind].groups).flatMap(([group, qs]) => qs.map(([q, hint = ""]) => ({ group, q, hint, a: "", own: false }))) });
const keep = () => navigator.storage?.persist?.().catch(() => {}); // asks the browser not to clear notes when disk space is low
function create(kind, g) {
  const n = blankNote(kind, g);
  if (!store(n)) return flash("This browser is not letting Earndex save notes. Turn off private browsing and try again.");
  keep();
  location.hash = "note-" + n.id;
}
// Called from a game's page: carries on with the study of that game if there is one.
function study(g) {
  readAll();
  const old = [...notes.values()].filter(n => n.kind === "study" && n.game?.id === g.id).sort((a, b) => b.edited - a.edited)[0];
  old ? location.hash = "note-" + old.id : create("study", g);
}
const studied = g => [...notes.values()].some(n => n.kind === "study" && n.game?.id === g.id);

// A short note for one game, opened under its row in the games list.
const quickNote = g => [...notes.values()].find(n => n.kind === "game" && n.game?.id === g.id);
let closeQuick = () => {};
function quickCell(g) {
  const b = el("button", { type: "button", class: "nbtn", "aria-expanded": "false" }), page = svgEl("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" });
  page.append(svgEl("path", { d: "M5 2.8h7.2L16 6.6v10.6H5z", class: "sheet" }), svgEl("path", { d: "M7.8 9.2h5.4M7.8 12.4h5.4" }));
  b.append(page);
  const mark = () => { const has = !!quickNote(g); b.classList.toggle("has", has); b.title = has ? "Open note" : "Add note"; b.setAttribute("aria-label", `${b.title} for ${g.name}`); };
  mark();
  b.onclick = e => { e.stopPropagation(); const mine = b.getAttribute("aria-expanded") === "true"; closeQuick(); if (!mine) openQuick(g, b, mark); };
  return el("td", { class: "phone note-cell", onclick: e => e.stopPropagation() }, b);
}
function openQuick(g, b, mark) {
  readAll();
  let n = quickNote(g), timer, dirty = false;
  const area = el("textarea", { rows: 3, "aria-label": `Note for ${g.name}`, placeholder: "What works, what is missing, what you would change" }), status = el("span", { class: "note", role: "status" }, n ? `Edited ${when(n.edited)}` : "Saves as you type");
  area.value = n ? n.fields[0]?.a || "" : "";
  const fit = () => { area.style.height = "auto"; area.style.height = area.scrollHeight + 2 + "px"; };
  const write = () => {
    clearTimeout(timer);
    if (!dirty) return;
    dirty = false;
    if (!area.value.trim() && (!n || n.fields.length < 2)) { // an emptied note is removed
      if (n) { try { localStorage.removeItem(KEY + n.id); } catch {} notes.delete(n.id); n = null; }
      status.textContent = "Empty"; return mark();
    }
    if (!n) { n = blankNote("game", g); keep(); }
    n.fields[0].a = area.value; n.edited = Date.now();
    status.textContent = store(n) ? "Saved" : "Not saved. This browser is not letting Earndex save notes."; mark();
  };
  area.oninput = () => { dirty = true; status.textContent = "Saving"; clearTimeout(timer); timer = setTimeout(write, 300); fit(); };
  const close = () => { write(); row.remove(); b.setAttribute("aria-expanded", "false"); closeQuick = () => {}; flush = () => {}; };
  const shut = () => { close(); b.focus(); };
  const row = el("tr", { class: "quick" }, el("td", { colspan: "9" }, el("div", {}, area, el("div", { class: "qacts" }, status, button(studied(g) ? "Open my study" : "Start a full study", () => { close(); study(g); }, "link"), button("Done", shut)))));
  row.onkeydown = e => { if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); shut(); } };
  b.closest("tr").after(row); b.setAttribute("aria-expanded", "true");
  closeQuick = close; flush = write;
  fit(); area.focus({ preventScroll: true }); area.setSelectionRange(area.value.length, area.value.length); row.scrollIntoView({ block: "nearest" });
}

const box = $("notes"), line = $("nmsg");
let hideFlash;
function flash(t, undo) {
  clearTimeout(hideFlash);
  line.replaceChildren(t, ...(undo ? [" ", el("button", { type: "button", class: "link", onclick: () => { undo(); line.hidden = true; } }, "Undo")] : []));
  line.hidden = false;
  hideFlash = setTimeout(() => line.hidden = true, 9000);
}
const button = (label, onclick, cls = "soft") => el("button", { type: "button", class: cls, onclick }, label);
const pick = (name, url) => https(url) ? el("img", { src: url, alt: "", loading: "lazy" }) : el("span", { class: "noimg" });

// Plain text with any web address turned into a link.
const linked = t => el("p", { class: "answer" }, ...t.trim().split(/(https:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/).map((s, i) => i % 2 ? el("a", { href: s, target: "_blank", rel: "noopener" }, s) : s));

function asText(n) {
  const out = [`# ${titleOf(n)}`, `${TEMPLATES[n.kind].name}, ${when(n.edited)}`], g = n.game;
  if (n.link) out.push(`Link: ${n.link}`);
  if (g) out.push(`Game: ${g.name}${g.place ? ` (https://www.roblox.com/games/${g.place})` : ""}\nOn ${when(g.at)}: ${full(g.playing)} players online, ${g.rank ? `earning rank #${g.rank}` : "not in the top earning list"}, about ${compact(g.robux)} Robux or $${compact(g.dollars)} a month (estimate)`);
  if (n.kind === "study" || n.kind === "idea") out.push(`Decision: ${n.verdict}`);
  let group = "";
  for (const f of n.fields) {
    if (f.group && f.group !== group) out.push(`## ${f.group}`);
    group = f.group;
    out.push(`**${f.q}**\n${f.a.trim() || "(not answered yet)"}`);
  }
  return out.join("\n\n") + "\n";
}
function save(name, body, type) {
  const a = el("a", { href: URL.createObjectURL(new Blob([body], { type })), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const day = () => new Date().toLocaleDateString("en-CA");

function showList() {
  const all = [...notes.values()].sort((a, b) => b.edited - a.edited), find = el("input", { type: "search", placeholder: "Search your notes", "aria-label": "Search your notes", autocomplete: "off" }), list = el("div", { class: "nlist" });
  const paint = () => {
    const q = find.value.trim().toLowerCase(), hits = all.filter(n => !q || asText(n).toLowerCase().includes(q));
    list.replaceChildren(...hits.map(n => el("a", { href: "#note-" + n.id, class: "nrow" }, n.game ? pick(n.title, n.game.icon) : null,
      el("span", { class: "nname" }, el("b", {}, titleOf(n)), el("small", {}, TEMPLATES[n.kind].name)),
      el("span", { class: "nside" }, n.verdict !== VERDICTS[0] ? el("b", {}, n.verdict) : null, el("small", {}, n.fields.length > 1 ? `${answered(n)} of ${n.fields.length} answered` : ""), el("small", {}, `Edited ${when(n.edited)}`)))));
    if (!hits.length) list.append(el("p", { class: "note" }, "No notes match that search."));
  };
  find.oninput = paint; paint();
  const file = el("input", { type: "file", accept: ".json,application/json", hidden: "", id: "nfile" });
  file.onchange = async () => {
    try {
      const data = JSON.parse(await file.files[0].text()), got = (Array.isArray(data.notes) ? data.notes : []).map(clean).filter(Boolean);
      if (!got.length) throw 0;
      // The newer copy of a note is kept, so restoring an old file cannot undo later work.
      const fresh = got.filter(n => !notes.has(n.id) || notes.get(n.id).edited < n.edited), ok = fresh.every(store);
      showList(); flash(ok ? `${fresh.length} note${fresh.length === 1 ? "" : "s"} restored.${fresh.length < got.length ? " The rest were already here." : ""}` : "This browser is out of space, so some notes were not restored.");
    } catch { flash("That file is not an Earndex notes backup."); }
  };
  const last = +pref("notesBackup");
  const backup = () => { save(`earndex-notes-${day()}.json`, JSON.stringify({ app: "earndex", notes: all }, null, 1), "application/json"); pref("notesBackup", String(Date.now())); showList(); };
  box.replaceChildren(
    el("div", { class: "nhead" }, el("h2", {}, "Notes"), all.length > 5 ? find : null),
    el("div", { class: "kinds" }, ...Object.entries(TEMPLATES).filter(([, t]) => !t.hidden).map(([k, t]) => el("button", { type: "button", onclick: () => create(k) }, el("b", {}, t.name), el("span", {}, t.about)))),
    all.length ? list : el("p", { class: "nempty" }, "No notes yet. Choose a template above, or use the note button beside any game."),
    el("div", { class: "nfoot" }, el("p", { class: "note" }, `Notes are saved in this browser only. Nobody else can see them, but clearing your browser data deletes them. ${last ? `Last backup: ${when(last)}.` : all.length ? "You have not made a backup yet." : ""}`),
      all.length ? button("Back up notes", backup) : null, button("Restore from backup", () => file.click()), file));
}

// Choose the game a study is about: type a name from the tracked list, or paste a Roblox link.
function gamePicker(n, done) {
  const input = el("input", { type: "search", placeholder: "Game name or Roblox link", autocomplete: "off", "aria-label": "Game to study" }), list = el("div", { class: "found" });
  let turn = 0;
  input.oninput = async () => {
    const q = input.value.trim(), id = linkId(q), mine = ++turn, choose = g => { n.game = snapshot(g); if (!n.title.trim()) n.title = g.name; done(); };
    if (q.length < 2) return list.replaceChildren();
    if (!D) return list.replaceChildren(el("p", { class: "note" }, "Game data has not loaded. You can type a title and carry on."));
    let hits = D.games.filter(g => id ? String(g.place) === id : g.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.playing - a.playing).slice(0, 5);
    if (!hits.length && id) {
      list.replaceChildren(el("p", { class: "note" }, "Looking up that game"));
      try { const u = await relay("apis", `universes/v1/places/${id}/universe`); hits = u.universeId ? await fetchGames([String(u.universeId)]) : []; } catch {}
      if (mine !== turn) return;
    }
    list.replaceChildren(...hits.map(g => el("button", { type: "button", onclick: () => choose(g) }, icon(g), el("span", {}, g.name))), ...(hits.length ? [] : [el("p", { class: "note" }, id ? "That game could not be looked up. Try again in a minute." : "Not in the tracked list. Paste its Roblox link instead.")]));
  };
  return el("div", { class: "gpick" }, input, list);
}
function gameCard(n, redo) {
  const s = n.game, now = D?.games.find(g => g.id === s.id), g = now ? snapshot(now) : s, fact = (k, v, c = "") => el("div", {}, el("small", {}, k), el("b", { class: c }, v));
  return el("div", { class: "gcard" }, el("div", { class: "gname" }, pick(s.name, g.icon), el("b", {}, s.name), el("span", {}, now ? button("Open game", () => open(now), "link") : s.place ? el("a", { class: "link", href: `https://www.roblox.com/games/${s.place}`, target: "_blank", rel: "noopener" }, "Open on Roblox") : null, redo ? button("Change", redo, "link") : null)),
    el("div", { class: "gfacts" }, fact("Players online", full(g.playing)), fact("Earning rank", g.rank ? "#" + g.rank : "Not ranked"), fact("Robux/mo (est.)", robux(g.robux), "robux"), fact("$/mo (est.)", "$" + compact(g.dollars), "usd")),
    el("p", { class: "note" }, now ? `Latest numbers. When you started on ${when(s.at)}, it had ${full(s.playing)} players${s.rank ? ` and ranked #${s.rank}` : ""}.` : `Numbers from ${when(s.at)}.`));
}

function showNote(n, reading) {
  const t = TEMPLATES[n.kind], status = el("span", { class: "note", role: "status" }, "Saved"), left = el("span", { class: "note" });
  let timer, dirty = false;
  const count = () => left.textContent = n.fields.length > 1 ? `${answered(n)} of ${n.fields.length} answered` : "";
  const write = () => { clearTimeout(timer); if (!dirty) return; dirty = false; n.edited = Date.now(); status.textContent = store(n) ? "Saved" : "Not saved. This browser is out of space. Copy your text somewhere safe."; };
  const touch = () => { dirty = true; status.textContent = "Saving"; clearTimeout(timer); timer = setTimeout(write, 400); count(); };
  flush = write;
  const again = (r = reading) => { write(); showNote(n, r); };
  const remove = () => { dirty = false; clearTimeout(timer); flush = () => {}; try { localStorage.removeItem(KEY + n.id); } catch {} notes.delete(n.id); location.hash = "notes"; flash(`“${titleOf(n)}” was deleted.`, () => { store(n); location.hash = "note-" + n.id; }); };
  const copy = async () => { write(); try { await navigator.clipboard.writeText(asText(n)); flash("Copied. You can paste it into Claude or any document."); } catch { save(`${titleOf(n).replace(/[^\p{L}\d ]/gu, "").trim() || "note"}.md`, asText(n), "text/markdown"); } };
  const area = f => { const a = el("textarea", { rows: 2, id: "f" + n.fields.indexOf(f) }); a.value = f.a; const fit = () => { a.style.height = "auto"; a.style.height = a.scrollHeight + 2 + "px"; }; a.oninput = () => { f.a = a.value; fit(); touch(); }; requestAnimationFrame(fit); return a; };

  const body = [], decide = n.kind === "study" || n.kind === "idea";
  if (reading) {
    body.push(el("h2", { class: "ntitle" }, titleOf(n)));
    if (https(n.link)) body.push(el("p", { class: "nlink" }, el("a", { href: n.link, target: "_blank", rel: "noopener" }, n.link)));
    if (n.game) body.push(gameCard(n));
    if (decide) body.push(el("p", {}, "Decision: ", el("b", {}, n.verdict)));
  } else {
    const title = el("input", { class: "ntitle", placeholder: n.kind === "study" ? "Title, such as the game's name" : "Title", "aria-label": "Title", autocomplete: "off" });
    title.value = n.title; title.oninput = () => { n.title = title.value; touch(); };
    body.push(title);
    if (t.link) { const l = el("input", { type: "url", placeholder: "https://www.youtube.com/watch?v=", autocomplete: "off" }); l.value = n.link; l.oninput = () => { n.link = l.value.trim(); touch(); }; body.push(el("label", { class: "field" }, el("span", {}, "Video link"), l)); }
    if (n.kind === "game" && n.game) body.push(gameCard(n));
    if (n.kind === "study") body.push(n.game ? gameCard(n, () => { n.game = null; dirty = true; again(); }) : gamePicker(n, () => { dirty = true; again(); }));
  }
  let group = null;
  for (const f of n.fields) {
    if (reading && !f.a.trim()) continue;
    if (f.group && f.group !== group) body.push(el("h3", {}, f.group));
    group = f.group;
    if (reading) body.push(el("div", { class: "field" }, el("b", {}, f.q), linked(f.a)));
    else body.push(el("div", { class: "field" }, el("label", { for: "f" + n.fields.indexOf(f) }, f.q, f.hint ? el("small", {}, f.hint) : null), area(f), f.own ? button("Remove question", () => { const at = n.fields.indexOf(f); n.fields.splice(at, 1); dirty = true; again(); flash("Question removed.", () => { n.fields.splice(at, 0, f); dirty = true; again(); }); }, "link") : null));
  }
  if (reading && !answered(n)) body.push(el("p", { class: "nempty" }, "Nothing written yet. Choose Edit to start."));
  if (!reading) {
    const q = el("input", { placeholder: "Write your own question", "aria-label": "Your own question", autocomplete: "off" });
    body.push(el("form", { class: "addq", onsubmit: e => { e.preventDefault(); if (!q.value.trim()) return q.focus(); n.fields.push({ group: n.kind === "blank" || n.kind === "video" ? "" : "Your questions", q: q.value.trim(), hint: "", a: "", own: true }); dirty = true; again(); $("f" + (n.fields.length - 1)).focus(); } }, q, el("button", { class: "soft" }, "Add question")));
    if (decide) { const s = el("select", {}, ...VERDICTS.map(v => el("option", { value: v }, v))); s.value = n.verdict; s.oninput = () => { n.verdict = s.value; touch(); }; body.push(el("label", { class: "field verdict" }, el("span", {}, "Your decision"), s)); }
  } else if (answered(n) < n.fields.length) body.push(el("p", { class: "note" }, `Not answered yet: ${n.fields.filter(f => !f.a.trim()).map(f => f.q).join(" ")}`));
  box.replaceChildren(
    el("div", { class: "nbar" }, el("a", { href: "#notes", class: "link" }, "All notes"), left, status, el("span", { class: "nacts" }, button(reading ? "Edit" : "Read", () => { again(!reading); scrollTo(0, 0); }), button("Copy text", copy), button("Delete", remove))),
    el("article", {}, ...body));
  count();
}

let flush = () => {};
function route() {
  closeQuick(); flush(); flush = () => {};
  const at = location.hash.slice(1), on = at === "notes" || at.startsWith("note-");
  if ($("panel").open) $("panel").close();
  document.body.classList.toggle("noting", on);
  box.hidden = !on;
  for (const [id, yes] of [["tabgames", !on], ["tabnotes", on]]) yes ? $(id).setAttribute("aria-current", "page") : $(id).removeAttribute("aria-current");
  if (!on) return;
  readAll();
  const n = notes.get(at.slice(5));
  n ? showNote(n, answered(n) === n.fields.length) : showList();
  scrollTo(0, 0);
}
addEventListener("hashchange", route);
addEventListener("pagehide", () => flush());
document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
// A change made in another tab shows up here, unless this tab is in the middle of typing.
addEventListener("storage", e => { if (e.key?.startsWith(KEY) && !box.hidden && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) route(); });
readAll();
route();
