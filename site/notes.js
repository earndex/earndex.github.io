"use strict";
// Plain notes, either on their own or about one game. They are stored only in this browser (localStorage) and never
// sent anywhere. One file moves them, with the saved games, to another browser.
// One entry per note, so two open tabs never overwrite each other's notes.
const KEY = "note:", notes = new Map();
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
  try { localStorage.setItem(KEY + n.id, JSON.stringify(n)); notes.set(n.id, n); return true; } catch { return false; }
}
function drop(n) { try { localStorage.removeItem(KEY + n.id); } catch {} notes.delete(n.id); }
function readAll() {
  notes.clear();
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(KEY)) { try { const n = clean(JSON.parse(localStorage.getItem(k))); if (n?.text.trim()) notes.set(n.id, n); } catch {} } } catch {}
  // A game has one note. If there are two, the texts are joined, and the spare goes only after the joined one is safely stored.
  const first = new Map();
  for (const n of [...notes.values()].sort((a, b) => a.made - b.made)) {
    const a = n.game && first.get(n.game.id);
    if (!a) { if (n.game) first.set(n.game.id, n); continue; }
    const both = { ...a, text: a.text.includes(n.text) ? a.text : `${a.text}\n\n${n.text}`, edited: Math.max(a.edited, n.edited) };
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

// The note box, used under a game's row and in the Notes tab. A note opens for reading; Edit makes it editable.
let closeNote = () => {}, flush = () => {};
function noteBox(n, game, { changed, closed }) {
  const box = el("div", { class: "nbox" });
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
  const close = () => { write(); closeNote = flush = () => {}; box.remove(); closed(); };
  const remove = () => { const old = n; drop(n); n = null; close(); changed(); flash("Note deleted.", () => { store(old); changed(); }); };
  const read = () => box.replaceChildren(linked(n.text), el("div", { class: "qacts" }, el("span", { class: "note" }, `Edited ${when(n.edited)}`), button("Delete", remove), button("Edit", edit), button("Close", close, "soft")));
  const edit = () => {
    area = el("textarea", { rows: 3, "aria-label": game ? `Note for ${game.name}` : "Note", placeholder: game ? "What works, what is missing, what you would change" : "Write your note" });
    status = el("span", { class: "note", role: "status" }, "Saves as you type");
    area.value = n ? n.text : "";
    const fit = () => { area.style.height = "auto"; area.style.height = area.scrollHeight + 2 + "px"; };
    area.oninput = () => { dirty = true; status.textContent = "Saving"; clearTimeout(timer); timer = setTimeout(write, 300); fit(); };
    box.replaceChildren(area, el("div", { class: "qacts" }, status, button("Done", close, "soft")));
    requestAnimationFrame(() => { fit(); area.focus({ preventScroll: true }); area.setSelectionRange(area.value.length, area.value.length); box.scrollIntoView({ block: "nearest" }); });
  };
  box.onkeydown = e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); close(); } };
  closeNote = close; flush = write;
  n ? read() : edit();
  return box;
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
    cell.append(noteBox(noteFor(g), g, { changed: mark, closed: () => { row.remove(); b.setAttribute("aria-expanded", "false"); b.focus({ preventScroll: true }); } }));
    b.closest("tr").after(row); b.setAttribute("aria-expanded", "true"); row.scrollIntoView({ block: "nearest" });
  };
  return el("td", { class: "phone note-cell", onclick: e => e.stopPropagation() }, b);
}

// The Notes tab: every note, newest first. The first line of a plain note is its name.
function showNotes() {
  const list = el("div"), fresh = el("div");
  const paint = () => {
    const all = [...notes.values()].sort((a, b) => b.edited - a.edited);
    list.replaceChildren(...all.map(n => {
      const lines = n.text.trim().split("\n").filter(l => l.trim()), item = el("div", { class: "nitem" });
      const head = el("button", { type: "button", class: "nrow", "aria-expanded": "false" }, n.game && https(n.game.icon) ? el("img", { src: n.game.icon, alt: "", loading: "lazy" }) : null, el("span", {}, el("b", {}, n.game?.name || lines[0]), el("small", {}, (n.game ? lines[0] : lines[1]) || "")), el("small", {}, when(n.edited)));
      head.onclick = () => { const mine = head.getAttribute("aria-expanded") === "true"; closeNote(); if (mine) return; head.setAttribute("aria-expanded", "true"); item.append(noteBox(notes.get(n.id) || n, n.game, { changed: () => {}, closed: paint })); };
      item.append(head);
      return item;
    }));
    if (!all.length) list.append(el("p", { class: "nempty" }, "No notes yet. Choose New note, or use the note button beside any game."));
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
  const add = button("New note", () => { closeNote(); fresh.append(noteBox(null, null, { changed: () => {}, closed: paint })); }, "soft");
  paint();
  $("notes").replaceChildren(el("div", { class: "nhead" }, el("h2", {}, "Notes"), add), fresh, list,
    el("div", { class: "nfoot" }, el("p", { class: "note" }, "Notes and saved games stay in this browser only. To use them in another browser, download the file here and load it there."), button("Download file", download), button("Load file", () => file.click()), file));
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
addEventListener("storage", e => { if (e.key?.startsWith(KEY) && !document.querySelector(".nbox")) { readAll(); if (!$("notes").hidden) showNotes(); else if (D) draw(); } });
route();
