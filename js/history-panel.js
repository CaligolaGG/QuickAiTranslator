// History sidebar: list of saved translations, Windows-style multi-select, delete and export.

import { els, state } from "./state.js";
import { historyDb } from "./storage.js";
import { langCode } from "./config.js";
import { jpegUrl } from "./images.js";
import { escapeHtml } from "./utils.js";
import { entryTitle, isManga, shortDate } from "./entry.js";
import { exportEntry } from "./export.js";
import { showWarn } from "./editor.js";

const selected = new Set(); // ids of checked entries
let anchorId = null;        // last entry clicked without Shift: start point of Shift ranges
let onOpen = () => {};

export function initHistoryPanel(handlers) {
  onOpen = handlers.onOpen;

  els.selAll.onchange = () => {
    if (els.selAll.checked) state.history.forEach((e) => selected.add(e.id));
    else selected.clear();
    renderHistory();
  };
  els.delSel.onclick = deleteSelected;
  els.export.onclick = () => {
    const entry = state.history.find((h) => h.id === state.activeId);
    if (entry) exportEntry(entry);
  };
}

export async function loadHistory() {
  try {
    await historyDb.open();
    state.history = ((await historyDb.all()) || []).sort((a, b) => b.ts - a.ts);
  } catch {
    showWarn("History storage is unavailable in this browser; translations won't be saved.");
  }
  renderHistory();
}

export async function saveEntry(entry) {
  state.history.unshift(entry);
  setActive(entry.id);
  try { await historyDb.put(entry); } catch { showWarn("Couldn't save this translation to history."); }
}

export function setActive(id) {
  state.activeId = id;
  renderHistory();
}

// ---------- rendering ----------
function entryMeta(e) {
  const meta = [`${langCode(e.src)} → ${langCode(e.tgt)}`, shortDate(e.ts)];
  if (e.kind === "pdf") {
    meta.push(e.range[0] === e.range[1] ? `PDF p. ${e.range[0]}` : `PDF p. ${e.range[0]}–${e.range[1]}`);
    if (e.stopped) meta.push("stopped");
    return meta.join(" · ");
  }
  if (e.images.length && e.text) meta.push(`${e.images.length} img`);
  if (e.translationOnly) meta.push("translation only");
  if (e.advanced) meta.push("advanced");
  if (isManga(e) && e.images.length) meta.push("manga");
  if (e.stopped) meta.push("stopped");
  return meta.join(" · ");
}

export function renderHistory() {
  // Forget selections of entries that no longer exist.
  for (const id of [...selected]) if (!state.history.some((e) => e.id === id)) selected.delete(id);

  els.history.innerHTML = state.history.length ? "" : `<li class="h-empty">No translations yet.</li>`;
  state.history.forEach((e, i) => els.history.appendChild(renderItem(e, i)));
  updateToolbar();
}

function renderItem(e, i) {
  const li = document.createElement("li");
  li.className = "h-item" + (e.id === state.activeId ? " active" : "") + (selected.has(e.id) ? " checked" : "");
  li.innerHTML = `
    <input type="checkbox" aria-label="Select entry" ${selected.has(e.id) ? "checked" : ""}>
    <div class="h-body">
      <div class="h-title">${escapeHtml(entryTitle(e))}</div>
      <div class="h-meta">${escapeHtml(entryMeta(e))}</div>
    </div>
    ${e.kind === "pdf" ? `<span class="h-thumb h-pdf">PDF</span>`
      : e.images.length ? `<img class="h-thumb" alt="" src="${jpegUrl(e.images[0])}">` : ""}
    <button class="h-export" title="Export entry" aria-label="Export entry">⤓</button>`;

  li.querySelector(".h-export").onclick = (ev) => { ev.stopPropagation(); exportEntry(e); };

  // Windows-style selection: click opens, Ctrl+click toggles, Shift+click selects a range.
  const checkbox = li.querySelector("input");
  checkbox.onclick = (ev) => { ev.stopPropagation(); selectAt(i, checkbox.checked, ev.shiftKey); };
  li.onmousedown = (ev) => { if (ev.shiftKey) ev.preventDefault(); }; // no text highlight on Shift+click
  li.onclick = (ev) => {
    if (ev.shiftKey) selectAt(i, true, true);
    else if (ev.ctrlKey || ev.metaKey) selectAt(i, !selected.has(e.id), false);
    else { anchorId = e.id; onOpen(e); }
  };
  return li;
}

// ---------- selection ----------
// Sets entry i (or the range from the anchor to i) to `checked`.
function selectAt(i, checked, range) {
  const a = range && anchorId ? state.history.findIndex((h) => h.id === anchorId) : -1;
  const [from, to] = a >= 0 ? [Math.min(a, i), Math.max(a, i)] : [i, i];
  for (let k = from; k <= to; k++) {
    if (checked) selected.add(state.history[k].id);
    else selected.delete(state.history[k].id);
  }
  if (a < 0) anchorId = state.history[i].id;

  // Update in place (keeps the list's scroll position).
  els.history.querySelectorAll(".h-item").forEach((li, k) => {
    const on = selected.has(state.history[k].id);
    li.querySelector("input").checked = on;
    li.classList.toggle("checked", on);
  });
  updateToolbar();
}

function updateToolbar() {
  const n = selected.size;
  const total = state.history.length;
  els.selAll.checked = total > 0 && n === total;
  els.selAll.indeterminate = n > 0 && n < total;
  els.selAll.disabled = total === 0;
  els.delSel.disabled = n === 0;
  els.delSel.textContent = n ? `Delete (${n})` : "Delete";
  els.export.classList.toggle("hidden", !state.history.some((h) => h.id === state.activeId));
}

async function deleteSelected() {
  const ids = [...selected];
  if (!ids.length) return;
  const question = ids.length === state.history.length
    ? "Delete the entire history?"
    : `Delete ${ids.length} entr${ids.length > 1 ? "ies" : "y"}?`;
  if (!confirm(question)) return;

  try { await historyDb.remove(ids); } catch { showWarn("Couldn't delete from history."); return; }
  state.history = state.history.filter((e) => !selected.has(e.id));
  if (selected.has(state.activeId)) state.activeId = null;
  selected.clear();
  renderHistory();
}
