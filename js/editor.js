// Input card: server/model and language pickers, text box, attached images or PDF, switches, warnings.

import { els, state } from "./state.js";
import { LANGS, DEFAULT_SRC, DEFAULT_TGT, findLang } from "./config.js";
import { prefs } from "./storage.js";
import { toJpegBase64, jpegUrl } from "./images.js";
import { escapeHtml, plural } from "./utils.js";
import { initPdfPanel, loadPdfFile, setPdf, pdfProblem } from "./pdf/panel.js";
import { initModelSettings, renderModelSettings } from "./model-settings.js";
import { sortModels, modelOptions } from "./models.js";
import {
  initOcr, initOcrServers, loadOcrModels, selectOcrServer, ocrEnabled, ocrProblem, setExtractFirst, setOcrExtraPrompt,
} from "./ocr.js";

export function initEditor() {
  initLanguages();
  initImageInput();
  initModelSettings();
  initPdfPanel({ onChange: () => { syncSwitches(); validate(); } });
  initOcr({ onChange: validate });

  els.refresh.onclick = () => { loadModels(); if (ocrEnabled()) loadOcrModels(); };
  els.unloadBtn.onclick = unloadAllModels;
  els.server.onchange = () => selectServer(els.server.value);
  els.model.onchange = () => { prefs.set(modelPrefKey(), els.model.value); validate(); };
  els.text.addEventListener("input", validate);

  // Translation only and Advanced explanation are remembered; Manga-Translation always starts off.
  els.adv.checked = prefs.get("advanced", "0") === "1";
  els.adv.onchange = () => prefs.set("advanced", els.adv.checked ? "1" : "0");
  els.tonly.checked = prefs.get("translationOnly", "0") === "1";
  els.tonly.onchange = () => { prefs.set("translationOnly", els.tonly.checked ? "1" : "0"); syncSwitches(); };
  syncSwitches();

  // Extra prompt: appended to every prompt; remembered across sessions.
  setExtraPrompt(prefs.get("extraPrompt", ""));
  els.extra.addEventListener("input", () => { prefs.set("extraPrompt", els.extra.value); syncExtraBadge(); });

  els.viewer.onclick = closeViewer;
}

// Advanced explanation has no effect without the notes section, so it's disabled in Translation only mode.
// A PDF is always translated in book mode (translation only, page by page), so all three switches are off then.
function syncSwitches() {
  const pdf = !!state.pdf;
  els.tonly.disabled = pdf;
  els.manga.disabled = pdf;
  els.adv.disabled = els.tonly.checked || pdf;
}

// ---------- extra prompt ----------
function setExtraPrompt(text) {
  els.extra.value = text;
  if (text.trim()) els.extraBox.open = true; // don't hide instructions that are being applied
  syncExtraBadge();
}
const syncExtraBadge = () => els.extraBadge.classList.toggle("hidden", !els.extra.value.trim());

// ---------- languages ----------
function initLanguages() {
  const options = LANGS.map((l) => `<option>${l.name}</option>`).join("");
  els.src.innerHTML = options;
  els.tgt.innerHTML = options;
  els.src.value = prefs.get("src", DEFAULT_SRC);
  els.tgt.value = prefs.get("tgt", DEFAULT_TGT);

  els.src.onchange = saveLangs;
  els.tgt.onchange = saveLangs;
  els.swap.onclick = () => {
    [els.src.value, els.tgt.value] = [els.tgt.value, els.src.value];
    saveLangs();
  };
}

function saveLangs() {
  prefs.set("src", els.src.value);
  prefs.set("tgt", els.tgt.value);
  validate();
}

// ---------- servers (from config.json) ----------
export function initServers(backends) {
  state.backends = backends;
  els.server.innerHTML = backends.map((b) => `<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`).join("");
  const saved = prefs.get("server", "");
  els.server.value = backends.some((b) => b.name === saved) ? saved : backends[0].name;
  state.backend = backends.find((b) => b.name === els.server.value);
  initOcrServers(backends);
}

// Switches to another server and loads its models (optionally selecting `preferredModel`).
export async function selectServer(name, preferredModel) {
  const backend = state.backends.find((b) => b.name === name);
  if (!backend) return;
  state.backend = backend;
  els.server.value = name;
  prefs.set("server", name);
  await loadModels(preferredModel);
}

// The last used model is remembered per server ("model" is the key used before servers existed).
const modelPrefKey = () => `model:${state.backend.name}`;
const savedModel = () => prefs.get(modelPrefKey(), state.backend.kind === "ollama" ? prefs.get("model", "") : "");

// ---------- models ----------
export async function loadModels(preferredModel) {
  const backend = state.backend;
  setStatus("", `Connecting to ${backend.name}…`);
  state.errorMsg = "";
  state.models = [];
  els.model.innerHTML = `<option value="">Loading…</option>`;
  validate();

  let models;
  try {
    models = await backend.fetchModels();
  } catch {
    if (state.backend !== backend) return; // the user switched server meanwhile
    els.model.innerHTML = `<option value="">—</option>`;
    setStatus("err", `${backend.name} unreachable`);
    showWarn(backend.unreachableHint);
    renderModelSettings();
    return;
  }
  if (state.backend !== backend) return;
  renderModelSettings(); // the server type (LM Studio or not) is known now

  state.models = sortModels(models);
  els.model.innerHTML = modelOptions(models);
  const wanted = [preferredModel, savedModel()].find((n) => n && models.some((m) => m.name === n));
  if (wanted) els.model.value = wanted;
  setStatus("ok", `${backend.name} · ${plural(models.length, "model")}`);
  validate();
}

export const currentModel = () => state.models.find((m) => m.name === els.model.value);

// ---------- unload ----------
// Unloads every loaded model on every configured server (Ollama, LM Studio).
// Resolves with { unloaded: [names], failed: [servers not reachable] }.
export async function unloadEverything() {
  const unloaded = [];
  const failed = [];
  for (const backend of state.backends) {
    if (!backend.unloadAll) continue;
    try {
      unloaded.push(...await backend.unloadAll());
    } catch {
      failed.push(backend.name); // server not running: nothing to unload there
    }
  }
  return { unloaded, failed };
}

// ⏏ button: unloads everything and reports it in the status line.
let statusTimer = 0;
async function unloadAllModels() {
  if (state.controller) return;
  els.unloadBtn.disabled = true;
  const before = { cls: els.statusDot.className, text: els.statusText.textContent };
  setStatus("", "Unloading models…");
  const { unloaded, failed } = await unloadEverything();

  els.unloadBtn.disabled = !!state.controller;
  const message = unloaded.length ? `Unloaded ${plural(unloaded.length, "model")}` : "No models were loaded";
  setStatus("ok", message);
  els.statusText.title = unloaded.join("\n") + (failed.length ? `\n(not reachable: ${failed.join(", ")})` : "");
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    if (els.statusText.textContent !== message) return;
    els.statusDot.className = before.cls;
    els.statusText.textContent = before.text;
    els.statusText.title = "";
  }, 5000);
}

function setStatus(kind, text) {
  els.statusDot.className = "dot" + (kind ? " " + kind : "");
  els.statusText.textContent = text;
}

// ---------- images ----------
function initImageInput() {
  els.pick.onclick = () => els.file.click();
  els.file.onchange = () => { addFiles(els.file.files); els.file.value = ""; };

  for (const ev of ["dragenter", "dragover"]) {
    els.drop.addEventListener(ev, (e) => { e.preventDefault(); els.drop.classList.add("over"); });
  }
  for (const ev of ["dragleave", "drop"]) {
    els.drop.addEventListener(ev, (e) => { e.preventDefault(); els.drop.classList.remove("over"); });
  }
  els.drop.addEventListener("drop", (e) => addFiles(e.dataTransfer.files));
  // Don't let the browser open files dropped outside the drop zone.
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => e.preventDefault());

  // Paste images or a PDF from the clipboard anywhere on the page (text pastes behave normally).
  document.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.items || [])]
      .filter((it) => it.kind === "file" && (it.type.startsWith("image/") || it.type === "application/pdf"))
      .map((it) => it.getAsFile());
    if (files.length) { e.preventDefault(); addFiles(files); }
  });
}

const isPdf = (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name || "");

// A PDF takes over the input (one at a time); otherwise images are attached.
function addFiles(files) {
  if (state.controller) return;
  const pdf = [...files].find(isPdf);
  if (pdf) {
    loadPdfFile(pdf).then((error) => error && showWarn(error));
    return;
  }
  if (state.pdf) return;
  for (const file of [...files].filter((f) => f.type.startsWith("image/"))) {
    toJpegBase64(file)
      .then((b64) => { state.images.push({ b64, url: jpegUrl(b64) }); renderThumbs(); })
      .catch(() => showWarn(`Couldn't read image “${escapeHtml(file.name || "pasted image")}”.`));
  }
}

export function renderThumbs() {
  els.thumbs.innerHTML = "";
  state.images.forEach((im, i) => {
    const thumb = document.createElement("div");
    thumb.className = "thumb";
    thumb.innerHTML = `<img src="${im.url}" alt=""><button title="Remove" aria-label="Remove image">×</button>`;
    thumb.querySelector("img").onclick = () => openViewer(im.url);
    thumb.querySelector("button").onclick = () => { state.images.splice(i, 1); renderThumbs(); };
    els.thumbs.appendChild(thumb);
  });
  validate();
}

function openViewer(url) {
  els.viewer.querySelector("img").src = url;
  els.viewer.classList.remove("hidden");
}
export function closeViewer() { els.viewer.classList.add("hidden"); }

// ---------- validation & warnings ----------
export function validate() {
  if (state.pdf) return validatePdf();
  const m = currentModel();
  // Extract Text First: the OCR model reads the images, so only it needs vision.
  const ocr = state.images.length && ocrEnabled() ? ocrProblem() : "";
  // vision is null when the server can't tell (generic OpenAI-compatible servers): allow images then.
  const imagesNeedVision = state.images.length && !ocrEnabled() && m && m.vision === false;
  let msg = ocr;
  if (imagesNeedVision) msg = `“${escapeHtml(m.name)}” can't read images. Pick a model marked 👁 (vision), or turn on Extract Text First.`;
  else if (!msg && els.src.value === els.tgt.value) msg = "Source and target languages are the same.";
  showMessage(msg);

  const empty = !state.images.length && !els.text.value.trim();
  els.go.disabled = !!state.controller || !m || empty || !!imagesNeedVision || !!ocr;
  if (!state.controller) els.go.textContent = "Translate";
}

// A text-only model can still translate a PDF's text; scanned pages and image notes are skipped.
function validatePdf() {
  const m = currentModel();
  const range = pdfProblem();
  const ocr = ocrEnabled() ? ocrProblem() : "";
  let msg = range || ocr;
  if (!msg && els.src.value === els.tgt.value) msg = "Source and target languages are the same.";
  if (!msg && m && m.vision === false && !ocrEnabled()) {
    msg = `“${escapeHtml(m.name)}” can't read images: scanned pages and the text inside images will be skipped.`;
  }
  showMessage(msg);
  els.go.disabled = !!state.controller || !m || !!range || !!ocr;
  if (!state.controller) els.go.textContent = "Translate PDF";
}

function showMessage(msg) {
  msg = msg || state.errorMsg || state.configError;
  if (msg !== els.warn.innerHTML) els.warn.innerHTML = msg;
}

// Shows an error until the next attempt (validation messages take priority).
export function showWarn(html) {
  state.errorMsg = html;
  validate();
}

export function setRunning(on) {
  els.stop.classList.toggle("hidden", !on);
  els.unloadBtn.disabled = on; // don't unload the model that is answering
  if (on) els.go.textContent = "Translating…";
  validate(); // restores the idle label
}

// ---------- read / fill the form ----------
// Snapshot of the current request (later edits don't change what gets saved in history).
export { readPdfOptions } from "./pdf/panel.js";

export function readRequest() {
  return {
    server: state.backend.name,
    model: els.model.value,
    src: els.src.value,
    tgt: els.tgt.value,
    translationOnly: els.tonly.checked,
    advanced: els.adv.checked && !els.tonly.checked,
    manga: els.manga.checked,
    extraPrompt: els.extra.value.trim(),
    text: els.text.value.trim(),
    images: state.images.map((i) => i.b64),
  };
}

export function fillFromEntry(e, manga) {
  setPdf(null); // the original PDF isn't stored in history
  els.text.value = e.text || "";
  state.images = e.images.map((b64) => ({ b64, url: jpegUrl(b64) }));
  if (findLang(e.src)) els.src.value = e.src;
  if (findLang(e.tgt)) els.tgt.value = e.tgt;
  // Entries from another server switch to it (models load in the background); older entries have no server.
  if (e.server && state.backend && e.server !== state.backend.name && state.backends.some((b) => b.name === e.server)) {
    selectServer(e.server, e.model);
  } else if (state.models.some((m) => m.name === e.model)) {
    els.model.value = e.model;
  }
  els.tonly.checked = !!e.translationOnly;
  els.adv.checked = !!e.advanced;
  syncSwitches();
  els.manga.checked = manga;
  // Entries made with Extract Text First turn it back on with their OCR model.
  setExtractFirst(!!e.ocr);
  if (e.ocr?.extraPrompt !== undefined) setOcrExtraPrompt(e.ocr.extraPrompt); // shown, not saved as the remembered one
  if (e.ocr && state.backends.some((b) => b.name === e.ocr.server)) {
    if (e.ocr.server !== state.ocrBackend?.name || !state.ocrModels.length) selectOcrServer(e.ocr.server, e.ocr.model);
    else if (state.ocrModels.some((m) => m.name === e.ocr.model)) els.ocrModel.value = e.ocr.model;
  }
  if (e.extraPrompt !== undefined) setExtraPrompt(e.extraPrompt); // shown, not saved as the remembered one
  state.errorMsg = "";
  renderThumbs();
}

export function resetEditor() {
  setPdf(null);
  els.text.value = "";
  state.images = [];
  renderThumbs();
  els.text.focus();
}
