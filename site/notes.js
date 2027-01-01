"use strict";
// Plain notes, either on their own or about one game. They are stored only in this browser (localStorage) and never
// sent anywhere. One file moves them, with the saved games, to another browser.
// One entry per note, so two open tabs never overwrite each other's notes.
const KEY = "note:", notes = new Map();
let closeNote = () => {}, flush = () => {}, busyNote = () => null; // busyNote: the id of the note being edited
const when = t => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const str = (v, max = 200000) => typeof v === "string" ? v.slice(0, max) : "";

// Checks a stored note or one from a file, which could contain anything. Notes made with the first version had
// questions; their answers become plain text here.
function clean(n) {
  if (!n || typeof n !== "object" || !/^[\w-]{1,60}$/.test(n.id)) return null;
  const g = n.game && /^\d+$/.test(n.game.id) ? { id: String(n.game.id), name: str(n.game.name, 300), icon: https(n.game.icon) } : null, num = v => Number.isFinite(v) ? v : Date.now();
  let body = str(n.text);
  if (Array.isArray(n.fields)) {
    const done = n.fields.filter(f => f && str(f.a).trim()), title = str(n.title).trim();
    body = [title && title !== g?.name ? title : "", str(n.link), ["Build it", "Maybe", "Skip"].includes(n.verdict) ? `Decision: ${n.verdict}` : "", ...done.map(f => n.fields.length > 1 ? `${str(f.q)}\n${f.a.trim()}` : f.a)].filter(Boolean).join("\n\n");
    if (!done.length && (g || !body)) body = "";
  }
  return { id: n.id, text: body, game: g, made: num(n.made), edited: num(n.edited) };
}
function store(n) {
  const gone = readJson("gone");
  if (gone[n.id]) { if (gone[n.id] >= n.edited) n = { ...n, edited: Date.now() + 1 }; delete gone[n.id]; try { localStorage.setItem("gone", JSON.stringify(gone)); } catch {} } // brought back after a delete
  try { localStorage.setItem(KEY + n.id, JSON.stringify(n)); notes.set(n.id, n); changedHere(); return true; } catch { return false; }
}
// The time of a delete is kept, so that sync deletes the note elsewhere too.
function drop(n) { try { localStorage.removeItem(KEY + n.id); localStorage.setItem("gone", JSON.stringify({ ...readJson("gone"), [n.id]: Math.max(Date.now(), n.edited + 1) })); } catch {} notes.delete(n.id); changedHere(); }
function readAll() {
  notes.clear();
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(KEY)) { try { const n = clean(JSON.parse(localStorage.getItem(k))); if (n?.text.trim()) notes.set(n.id, n); } catch {} } } catch {}
  // A game has one note. If there are two, the texts are joined, and the spare goes only after the joined one is safely stored.
  if (busyNote()) return; // not while one of them is being written
  const first = new Map();
  for (const n of [...notes.values()].sort((a, b) => a.made - b.made || (a.id < b.id ? -1 : 1))) {
    const a = n.game && first.get(n.game.id);
    if (!a) { if (n.game) first.set(n.game.id, n); continue; }
    const both = { ...a, text: a.text.includes(n.text) ? a.text : `${a.text}\n\n${n.text}`, edited: Math.max(Date.now(), a.edited + 1, n.edited + 1) };
    if (store(both)) { first.set(n.game.id, both); drop(n); }
  }
}
const noteFor = g => [...notes.values()].find(n => n.game?.id === g.id);

const button = (label, onclick, cls = "link") => el("button", { type: "button", class: cls, onclick }, label);
const linked = t => el("p", { class: "ntext" }, ...t.trim().split(/(https:\/\/[^\s<>"]+[^\s<>".,;:!?)\]])/).map((s, i) => i % 2 ? el("a", { href: s, target: "_blank", rel: "noopener" }, s) : s));
let hideFlash;
function flash(t, undo) {
  clearTimeout(hideFlash);
  $("nmsg").replaceChildren(t, ...(undo ? [" ", button("Undo", () => { undo(); $("nmsg").hidden = true; })] : []));
  $("nmsg").hidden = false;
  hideFlash = setTimeout(() => $("nmsg").hidden = true, 9000);
}

// Height changes glide instead of jumping. People who ask their device for less motion get them at once.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
function glide(box, from, to) {
  const a = box.animate([{ height: from + "px", opacity: from ? 1 : 0 }, { height: to + "px", opacity: to ? 1 : 0 }], { duration: calm.matches ? 0 : 260, easing: "cubic-bezier(.3,0,.1,1)", fill: to ? "none" : "forwards" });
  return a.finished.catch(() => {});
}
const inView = box => { if (!box.isConnected) return; const r = box.getBoundingClientRect(); if (r.height < innerHeight && r.bottom > innerHeight) box.scrollIntoView({ block: "nearest", behavior: calm.matches ? "auto" : "smooth" }); };

// The note box, used under a game's row and in the Notes tab. A note opens for reading; Edit makes it editable.
// It is added to `parent` and glides open. `shut` runs as it starts to close, `closed` once it is gone.
function noteBox(parent, n, game, { changed = () => {}, shut = () => {}, closed = () => {} }) {
  const box = el("div", { class: "nbox" }), wrap = el("div", { class: "nwrap" }, box);
  let timer, dirty = false, area, status;
  const write = () => {
    clearTimeout(timer);
    if (!dirty) return;
    dirty = false;
    if (!area.value.trim()) { if (n) drop(n); n = null; status.textContent = "Empty"; return changed(); } // an emptied note is removed
    if (!n) { n = { id: crypto.randomUUID(), text: "", game: game ? { id: game.id, name: game.name, icon: https(game.icon) } : null, made: Date.now() }; navigator.storage?.persist?.().catch(() => {}); }
    n = { ...n, text: area.value, edited: Date.now() };
    status.textContent = store(n) ? "Saved" : "Not saved. This browser is not letting Earndex save notes.";
    changed();
  };
  const close = () => { write(); closeNote = flush = () => {}; busyNote = () => null; changedHere(true); shut(n); wrap.inert = true; glide(wrap, wrap.offsetHeight, 0).then(() => { wrap.remove(); closed(n); }); };
  const remove = () => { const old = n; drop(n); n = null; close(); changed(); flash("Note deleted.", () => { store(old); changedHere(true); changed(); }); };
  const read = () => box.replaceChildren(linked(n.text), el("div", { class: "qacts" }, el("span", { class: "note" }, `Edited ${when(n.edited)}`), button("Delete", remove), button("Edit", () => { const before = wrap.offsetHeight; edit(); glide(wrap, before, wrap.offsetHeight).then(() => inView(wrap)); }), button("Close", close, "soft")));
  const edit = () => {
    if (n) n = notes.get(n.id) || n; // sync may have brought a newer text
    busyNote = () => n?.id || "new";
    area = el("textarea", { rows: 3, "aria-label": game ? `Note for ${game.name}` : "Note", placeholder: game ? "What works, what is missing, what you would change" : "Write your note" });
    status = el("span", { class: "note", role: "status" }, "Saves as you type");
    area.value = n ? n.text : "";
    const fit = () => { area.style.height = "auto"; area.style.height = area.scrollHeight + 2 + "px"; };
    area.oninput = () => { dirty = true; status.textContent = "Saving"; clearTimeout(timer); timer = setTimeout(write, 300); fit(); };
    box.replaceChildren(area, el("div", { class: "qacts" }, status, button("Done", close, "soft")));
    fit(); area.focus({ preventScroll: true }); area.setSelectionRange(area.value.length, area.value.length);
  };
  box.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); close(); } };
  closeNote = close; flush = write;
  parent.append(wrap);
  n ? read() : edit();
  glide(wrap, 0, wrap.offsetHeight).then(() => inView(wrap));
}

// The note button at the end of each game's row.
function noteCell(g) {
  const b = el("button", { type: "button", class: "nbtn", "aria-expanded": "false" }), page = svgEl("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" });
  page.append(svgEl("path", { d: "M5 2.8h7.2L16 6.6v10.6H5z", class: "sheet" }), svgEl("path", { d: "M7.8 9.2h5.4M7.8 12.4h5.4" }));
  b.append(page);
  const mark = () => { const has = !!noteFor(g); b.classList.toggle("has", has); b.title = has ? "Open note" : "Add note"; b.setAttribute("aria-label", `${b.title} for ${g.name}`); };
  mark();
  b.onclick = e => {
    e.stopPropagation();
    const mine = b.getAttribute("aria-expanded") === "true";
    closeNote();
    if (mine) return;
    readAll();
    const cell = el("td", { colspan: "9" }), row = el("tr", { class: "quick" }, cell);
    b.closest("tr").after(row); b.setAttribute("aria-expanded", "true");
    noteBox(cell, noteFor(g), g, { changed: mark, shut: () => { b.setAttribute("aria-expanded", "false"); b.focus({ preventScroll: true }); }, closed: () => row.remove() });
  };
  return el("td", { class: "phone note-cell", onclick: e => e.stopPropagation() }, b);
}

// The Notes tab: every note, newest first. The first line of a plain note is its name.
function showNotes() {
  const list = el("div"), fresh = el("div");
  const empty = el("p", { class: "nempty" }, "No notes yet. Choose New note, or use the note button beside any game.");
  const count = () => empty.hidden = notes.size > 0;
  // Each row updates itself, so the list never jumps while you read or edit.
  const entry = id => {
    const item = el("div", { class: "nitem" }), head = el("button", { type: "button", class: "nrow", "aria-expanded": "false" });
    const fill = () => {
      const n = notes.get(id);
      if (!n) return;
      const lines = n.text.trim().split("\n").filter(l => l.trim());
      head.replaceChildren(...[n.game && https(n.game.icon) ? el("img", { src: n.game.icon, alt: "", loading: "lazy" }) : null, el("span", {}, el("b", {}, n.game?.name || lines[0]), el("small", {}, (n.game ? lines[0] : lines[1]) || "")), el("small", {}, when(n.edited))].filter(Boolean));
    };
    const sync = () => { // after a delete the row glides away, and Undo brings it back
      count();
      if (notes.has(id)) { fill(); if (item.hidden) { item.hidden = false; glide(item, 0, item.offsetHeight); } }
      else if (!item.hidden && !item.querySelector(".nwrap:not([inert])")) glide(item, item.offsetHeight, 0).then(() => { item.hidden = true; item.getAnimations().forEach(a => a.cancel()); });
    };
    head.onclick = () => {
      const mine = head.getAttribute("aria-expanded") === "true", n = notes.get(id);
      closeNote();
      if (mine || !n) return;
      head.setAttribute("aria-expanded", "true");
      noteBox(item, n, n.game, { changed: sync, shut: () => { head.setAttribute("aria-expanded", "false"); sync(); } });
    };
    fill(); item.append(head);
    return item;
  };
  const file = el("input", { type: "file", accept: ".json,application/json", hidden: "", id: "nfile" });
  file.onchange = async () => {
    try {
      const data = JSON.parse(await file.files[0].text());
      if (data?.app !== "earndex") throw 0;
      const got = (Array.isArray(data.notes) ? data.notes : []).map(clean).filter(n => n?.text.trim()), games = (Array.isArray(data.saved) ? data.saved : []).map(String).filter(i => /^\d+$/.test(i));
      // The newer copy of a note is kept, so an old file cannot undo later work.
      const ok = got.filter(n => !notes.has(n.id) || notes.get(n.id).edited < n.edited).every(store), more = games.filter(i => !saved.has(i)).length;
      for (const i of games) saved.add(i);
      keepSaved(); readAll(); if (D) draw(); showNotes();
      flash(ok ? `Loaded ${got.length} note${got.length === 1 ? "" : "s"} and ${more} new saved game${more === 1 ? "" : "s"}.` : "This browser is out of space, so some notes were not loaded.");
    } catch { flash("That is not an Earndex file."); }
  };
  const download = () => {
    const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify({ app: "earndex", saved: [...saved], notes: [...notes.values()] }, null, 1)], { type: "application/json" })), download: `earndex-${new Date().toLocaleDateString("en-CA")}.json` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const add = button("New note", () => { closeNote(); noteBox(fresh, null, null, { shut: n => { if (!n) return; const item = entry(n.id); list.prepend(item); count(); glide(item, 0, item.offsetHeight); } }); }, "soft");
  list.append(...[...notes.values()].sort((a, b) => b.edited - a.edited).map(n => entry(n.id))); count();
  $("notes").replaceChildren(el("div", { class: "nhead" }, el("h2", {}, "Notes"), add), fresh, list, empty,
    el("div", { class: "nfoot" }, ...syncPanel()), el("div", { class: "nfile" }, button("Download a copy", download), button("Load a copy", () => file.click()), file));
}

function route() {
  closeNote();
  const on = /^#note/.test(location.hash);
  if ($("panel").open) $("panel").close();
  document.body.classList.toggle("noting", on);
  $("notes").hidden = !on;
  for (const [id, yes] of [["tabgames", !on], ["tabnotes", on]]) yes ? $(id).setAttribute("aria-current", "page") : $(id).removeAttribute("aria-current");
  readAll();
  if (on) showNotes(); else if (D) draw(); // the list shows which games have notes
}
addEventListener("hashchange", () => { route(); scrollTo(0, 0); });
addEventListener("keydown", e => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) closeNote(); });
addEventListener("pagehide", () => flush());
document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
// A change made in another tab shows up here, unless a note is open.
addEventListener("storage", e => { if (e.key === "saved") { try { saved = new Set(JSON.parse(e.newValue || "[]")); } catch {} }
  if ((e.key?.startsWith(KEY) || e.key === "saved") && !document.querySelector(".nbox")) { readAll(); if (!$("notes").hidden) showNotes(); else if (D) draw(); } });
route();
