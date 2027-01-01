"use strict";
// Optional sync of notes and saved games through one file in the visitor's own private GitHub project.
// The browser talks to GitHub directly. The project name and access key are kept in this browser only.
const SYNC_FILE = "Earndex sync/data.json";
const keepJson = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const syncSetup = () => { const s = readJson("sync"); return /^[\w.-]+\/[\w.-]+$/.test(s.repo) && s.key ? s : null; };

async function github(s, path, options = {}) {
  const r = await fetch(`https://api.github.com/repos/${s.repo}${path}`, { ...options, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20000),
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${s.key}`, "X-GitHub-Api-Version": "2022-11-28", ...options.headers } });
  if (r.status === 401) throw Error("GitHub did not accept the access key. It may be wrong or expired.");
  return r;
}
const no = r => Error(r.status === 403 || r.status === 404 ? "The access key cannot open that project, or is not allowed to save to it." : `GitHub answered with error ${r.status}. It will try again.`);
async function pull(s) {
  const path = "/contents/" + SYNC_FILE.split("/").map(encodeURIComponent).join("/"), r = await github(s, path);
  if (r.status === 404) return { sha: undefined, data: {} };
  if (!r.ok) throw no(r);
  const f = await r.json();
  let body = f.content ? new TextDecoder().decode(Uint8Array.from(atob(f.content.replace(/\s/g, "")), c => c.charCodeAt(0))) : "";
  if (!body) { const big = await github(s, path, { headers: { Accept: "application/vnd.github.raw+json" } }); if (!big.ok) throw no(big); body = await big.text(); } // files over 1 MB
  let data;
  try { data = JSON.parse(body); } catch {}
  // A damaged file is left alone, so nothing in it can be overwritten.
  if (data?.app !== "earndex") throw Error(`The file “${SYNC_FILE}” in your project cannot be read, so nothing was changed.`);
  return { sha: f.sha, data };
}
async function push(s, data, sha) {
  const bytes = new TextEncoder().encode(JSON.stringify(data, null, 1));
  let bin = ""; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return github(s, "/contents/" + SYNC_FILE.split("/").map(encodeURIComponent).join("/"), { method: "PUT", body: JSON.stringify({ message: "Earndex notes and saved games", content: btoa(bin), sha }) });
}

// Notes become { id: note } and deleted ones { id: { gone: time } }. Saved games are { id: time }, negative once removed.
function unpack(d) {
  const out = { notes: {}, saved: {} };
  for (const [id, t] of Object.entries(d.gone || {})) if (/^[\w-]{1,60}$/.test(id) && t > Date.now() - 31536e6) out.notes[id] = { gone: t };
  for (const raw of Array.isArray(d.notes) ? d.notes : []) { const n = clean(raw); if (n?.text.trim() && !(out.notes[n.id]?.gone > n.edited)) out.notes[n.id] = n; }
  for (const [id, t] of Object.entries(d.saved || {})) if (/^\d+$/.test(id) && Number.isFinite(t) && t) out.saved[id] = t;
  return out;
}
const pack = x => {
  const order = (a, b) => a[0] < b[0] ? -1 : 1, all = Object.entries(x.notes).sort(order);
  return { app: "earndex", notes: all.filter(([, n]) => !n.gone).map(([, n]) => ({ id: n.id, text: n.text, game: n.game, made: n.made, edited: n.edited })), gone: Object.fromEntries(all.filter(([, n]) => n.gone).map(([id, n]) => [id, n.gone])), saved: Object.fromEntries(Object.entries(x.saved).sort(order)) };
};
const stamp = n => n.gone || n.edited;
// The newest change wins. If one note was changed in two browsers since they last met, both texts are kept.
// The note being typed in (busy) is not touched when it also changed elsewhere; that waits until it is closed.
function merge(mine, theirs, base, busy) {
  const here = { notes: {}, saved: {} }, there = { notes: {}, saved: {} };
  for (const id of new Set([...Object.keys(mine.notes), ...Object.keys(theirs.notes)])) {
    const a = mine.notes[id], b = theirs.notes[id];
    let win = !b || (a && stamp(a) >= stamp(b)) ? a : b;
    if (a && b && id === busy && stamp(b) !== base[id] && a.text !== b.text) { here.notes[id] = a; there.notes[id] = b; continue; }
    if (a && b && !a.gone && !b.gone && a.text !== b.text && a.edited !== base[id] && b.edited !== base[id]) {
      const other = win === a ? b : a;
      win = { ...win, text: win.text.includes(other.text) ? win.text : other.text.includes(win.text) ? other.text : `${win.text}\n\nAlso written in another browser:\n${other.text}`, edited: Math.max(Date.now(), a.edited + 1, b.edited + 1) };
    }
    here.notes[id] = there.notes[id] = win;
  }
  for (const id of new Set([...Object.keys(mine.saved), ...Object.keys(theirs.saved)])) {
    const a = mine.saved[id] || 0, b = theirs.saved[id] || 0;
    here.saved[id] = there.saved[id] = Math.abs(a) >= Math.abs(b) ? a : b;
  }
  return { here, there };
}

let syncState = "", syncedAt = 0, syncTimer, repaint = false;
function tell(t, bad) {
  syncState = t;
  $("syncnote").textContent = !syncSetup() ? "" : bad ? "Not syncing" : syncedAt ? "Synced" : "Syncing";
  $("syncnote").classList.toggle("down", !!bad);
  const line = $("syncline"); if (line) line.textContent = t;
}
function apply(here) {
  let changed = false;
  const gone = {};
  for (const [id, n] of Object.entries(here.notes)) {
    const k = KEY + id, old = localStorage.getItem(k);
    if (n.gone) { gone[id] = n.gone; if (old != null) { localStorage.removeItem(k); changed = true; } }
    else { const now = JSON.stringify(n); if (now !== old) { const before = clean(JSON.parse(old || "null")); localStorage.setItem(k, now); changed ||= before?.text !== n.text; } }
  }
  const ids = Object.keys(here.saved).filter(i => here.saved[i] > 0);
  if (ids.length !== saved.size || ids.some(i => !saved.has(i))) changed = true;
  saved = new Set(ids);
  keepJson("gone", gone); keepJson("savedAt", here.saved); localStorage.setItem("saved", JSON.stringify(ids));
  return changed;
}
async function syncOnce(s) {
  for (let turn = 0; turn < 5; turn++) {
    const { sha, data } = await pull(s);
    flush(); readAll();
    const times = readJson("savedAt"), mine = { notes: Object.fromEntries(Object.entries(readJson("gone")).map(([i, t]) => [i, { gone: t }])), saved: {} };
    for (const n of notes.values()) mine.notes[n.id] = n;
    for (const [i, t] of Object.entries(times)) if (t < 0) mine.saved[i] = t;
    for (const i of saved) mine.saved[i] = times[i] > 0 ? times[i] : 1;
    const theirs = unpack(data), { here, there } = merge(mine, theirs, readJson("syncBase"), busyNote());
    repaint = apply(here) || repaint;
    const next = pack(there);
    if (JSON.stringify(next) !== JSON.stringify(pack(theirs)) || (!sha && next.notes.length + Object.keys(next.saved).length)) {
      const r = await push(s, next, sha);
      if (r.status === 409 || r.status === 422) { await new Promise(r => setTimeout(r, 400 * (turn + 1))); continue; } // another browser saved first: read again and merge
      if (!r.ok) throw no(r);
    }
    const held = busyNote(), base = Object.fromEntries(next.notes.map(n => [n.id, n.edited]));
    if (held && here.notes[held] && here.notes[held] !== there.notes[held]) base[held] = readJson("syncBase")[held];
    keepJson("syncBase", base);
    return;
  }
  throw Error("Another browser is saving at the same time. It will try again.");
}
let running = null, again = false;
function syncNow() {
  const s = syncSetup();
  if (!s) return Promise.resolve(false);
  if (running) { again = true; return running; }
  clearTimeout(syncTimer); syncTimer = 0;
  const job = () => syncOnce(s);
  running = (navigator.locks ? navigator.locks.request("earndex-sync", job) : job()).then(() => {
    syncedAt = Date.now(); tell(`Syncing with ${s.repo}. Last synced at ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`); return true;
  }, e => { tell(`Not synced. ${e.name === "TypeError" || e.name === "TimeoutError" ? "GitHub could not be reached. It will try again." : e.message}`, true); return false; }).finally(() => {
    running = null;
    if (repaint && !document.querySelector(".nbox")) { repaint = false; readAll(); if (!$("notes").hidden) showNotes(); else if (D) draw(); if ($("saved").checked) loadExtras(); }
    if (again) { again = false; changedHere(); }
  });
  return running;
}
// Runs after any change here. Typing waits for a pause; closing a note goes straight away.
changedHere = soon => { clearTimeout(syncTimer); if (syncSetup()) syncTimer = setTimeout(syncNow, soon ? 300 : 5000); };
addEventListener("focus", () => { if (Date.now() - syncedAt > 5000) syncNow(); });
document.addEventListener("visibilitychange", () => { if (document.hidden ? syncTimer : Date.now() - syncedAt > 5000) syncNow(); });
addEventListener("online", syncNow);
setInterval(() => { if (!document.hidden) syncNow(); }, 60000);

// The part of the Notes tab about sync.
syncPanel = () => {
  const s = syncSetup();
  if (!s) return [el("p", { class: "note" }, "Notes and saved games stay in this browser only. Turn on sync to have them in every browser you use."), button("Turn on sync", () => { $("syncmsg").textContent = ""; $("syncdlg").showModal(); }, "soft")];
  return [el("p", { class: "note", id: "syncline" }, syncState || "Syncing"), button("Sync now", () => { tell("Syncing"); syncNow(); }), button("Turn off sync", () => { for (const k of ["sync", "syncBase"]) keepJson(k); clearTimeout(syncTimer); syncedAt = 0; tell(""); showNotes(); flash("Sync is off in this browser. Your notes are still here."); })];
};
$("syncform").onsubmit = async e => {
  e.preventDefault();
  const repo = $("srepo").value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$|\/$/g, ""), key = $("skey").value.trim(), msg = t => $("syncmsg").textContent = t;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return msg("Write the project as name/project, for example alex/my-notes.");
  if (!/^(github_pat_|ghp_)\w+$/.test(key)) return msg("That does not look like a GitHub access key. It starts with github_pat_.");
  $("syncgo").disabled = true; msg("Checking");
  try {
    const r = await github({ repo, key }, ""), about = r.ok ? await r.json() : null;
    if (!r.ok) throw no(r);
    if (!about.private) throw Error("That project is public, so anyone could read your notes. Choose a private one.");
    keepJson("sync", { repo, key }); keepJson("syncBase");
    if (!await syncNow()) { const why = syncState; keepJson("sync"); tell(""); throw Error(why); }
    $("skey").value = ""; $("syncdlg").close(); showNotes(); flash("Sync is on. Do the same in your other browsers.");
  } catch (x) { msg(x.name === "TypeError" || x.name === "TimeoutError" ? "GitHub could not be reached. Try again." : x.message); }
  $("syncgo").disabled = false;
};
$("syncno").onclick = () => $("syncdlg").close();
$("syncdlg").onclick = e => { if (e.target === $("syncdlg")) $("syncdlg").close(); };
tell("");
if (!$("notes").hidden) showNotes();
syncNow();
