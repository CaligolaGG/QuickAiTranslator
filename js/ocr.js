// "Extract Text First": an OCR model (any vision model, picked in its own server/model row) reads the text in
// the images first, then the translation model translates that text as plain text. Two requests in a row.
// "Load models" chooses whether both stay loaded, or only one at a time (the other is unloaded before each step,
// so two big models never share the VRAM/RAM).

import { els, state } from "./state.js";
import { prefs } from "./storage.js";
import { escapeHtml } from "./utils.js";
import { lang } from "./config.js";
import { sortModels, modelOptions } from "./models.js";
import { MANGA_RULES, appendExtraPrompt } from "./prompt.js";
import { NO_TEXT, isNoText } from "./pdf/prompts.js";
import { getModelSettings } from "./model-settings.js";
import { streamChatGuarded } from "./loop-guard.js";

let onChange = () => {};

export function initOcr(handlers) {
  onChange = handlers.onChange;
  els.extractFirst.checked = prefs.get("extractFirst", "0") === "1";
  els.extractFirst.onchange = () => {
    prefs.set("extractFirst", els.extractFirst.checked ? "1" : "0");
    syncOcrRow();
    if (els.extractFirst.checked && !state.ocrModels.length) loadOcrModels();
    onChange();
  };
  els.ocrLoad.value = prefs.get("ocrLoad", "both") === "one" ? "one" : "both";
  els.ocrLoad.onchange = () => prefs.set("ocrLoad", els.ocrLoad.value);
  els.ocrServer.onchange = () => selectOcrServer(els.ocrServer.value);
  els.ocrModel.onchange = () => { prefs.set(ocrPrefKey(), els.ocrModel.value); onChange(); };
  // OCR extra prompt: appended to the OCR prompt only; remembered across sessions.
  setOcrExtraPrompt(prefs.get("ocrExtraPrompt", ""));
  els.ocrExtra.addEventListener("input", () => { prefs.set("ocrExtraPrompt", els.ocrExtra.value); syncOcrExtraBadge(); });
  syncOcrRow();
}

export const ocrEnabled = () => els.extractFirst.checked;

export function setExtractFirst(on) {
  els.extractFirst.checked = on;
  syncOcrRow();
  if (on && !state.ocrModels.length) loadOcrModels();
}

function syncOcrRow() {
  els.ocrRow.classList.toggle("hidden", !ocrEnabled());
  els.ocrExtraBox.classList.toggle("hidden", !ocrEnabled());
}

// Shown (not saved as the remembered one) when a history entry is opened.
export function setOcrExtraPrompt(text) {
  els.ocrExtra.value = text;
  if (text.trim()) els.ocrExtraBox.open = true; // don't hide instructions that are being applied
  syncOcrExtraBadge();
}
const syncOcrExtraBadge = () => els.ocrExtraBadge.classList.toggle("hidden", !els.ocrExtra.value.trim());

// ---------- OCR server & model ----------
export function initOcrServers(backends) {
  els.ocrServer.innerHTML = backends.map((b) => `<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}</option>`).join("");
  const saved = prefs.get("ocrServer", "");
  els.ocrServer.value = backends.some((b) => b.name === saved) ? saved : state.backend.name;
  state.ocrBackend = backends.find((b) => b.name === els.ocrServer.value);
  if (ocrEnabled()) loadOcrModels();
}

export async function selectOcrServer(name, preferredModel) {
  const backend = state.backends.find((b) => b.name === name);
  if (!backend) return;
  state.ocrBackend = backend;
  els.ocrServer.value = name;
  prefs.set("ocrServer", name);
  await loadOcrModels(preferredModel);
}

const ocrPrefKey = () => `ocrModel:${state.ocrBackend.name}`;

export async function loadOcrModels(preferredModel) {
  const backend = state.ocrBackend;
  if (!backend) return;
  state.ocrModels = [];
  els.ocrModel.innerHTML = `<option value="">Loading…</option>`;
  onChange();
  let models;
  try {
    models = await backend.fetchModels();
  } catch {
    if (state.ocrBackend !== backend) return;
    els.ocrModel.innerHTML = `<option value="">${escapeHtml(backend.name)} unreachable</option>`;
    onChange();
    return;
  }
  if (state.ocrBackend !== backend) return;
  state.ocrModels = sortModels(models);
  els.ocrModel.innerHTML = modelOptions(models);
  // No remembered choice: a model with "ocr" in its name, else the smallest vision model.
  const fallback = models.find((m) => /ocr/i.test(m.name) && m.vision !== false) || models.find((m) => m.vision);
  const wanted = [preferredModel, prefs.get(ocrPrefKey(), ""), fallback?.name].find((n) => n && models.some((m) => m.name === n));
  if (wanted) els.ocrModel.value = wanted;
  onChange();
}

export const currentOcrModel = () => state.ocrModels.find((m) => m.name === els.ocrModel.value);

// What validate() needs to say about the OCR model ("" when it's fine).
export function ocrProblem() {
  const m = currentOcrModel();
  if (!m) return "Pick an <b>OCR</b> model (Extract Text First is on).";
  if (m.vision === false) return `The OCR model “${escapeHtml(m.name)}” can't read images. Pick a model marked 👁 (vision).`;
  return "";
}

// Snapshot of the OCR choice for a request, or null when Extract Text First is off.
export function readOcrRequest() {
  const model = currentOcrModel();
  if (!ocrEnabled() || !model) return null;
  // Reading text has one right answer: temperature 0 unless the user set one for that server.
  const settings = getModelSettings(state.ocrBackend);
  if (settings.temperature === null || settings.temperature === undefined) settings.temperature = 0;
  return {
    backend: state.ocrBackend, model, settings, oneAtATime: els.ocrLoad.value === "one", extraPrompt: els.ocrExtra.value.trim(),
  };
}

// ---------- prompts & requests ----------
const readingHint = (src) => (src.name === "Japanese"
  ? " Japanese vertical text is read top to bottom, starting from the rightmost column."
  : "");

// extraPrompt: the user's "OCR extra prompt", appended at the end.
export function buildOcrPrompt({ srcName, manga = false, extraPrompt = "" }) {
  const src = lang(srcName);
  const lines = [
    `Transcribe all the text in this image exactly as written. The text is in ${src.name}.`,
    `Write it in reading order, one line for each line of text${manga ? " or speech bubble" : ""}.${readingHint(src)}`,
    "Reply with ONLY the text: no translation, no romanization, no descriptions, no comments.",
    `If the image contains no text, reply exactly: ${NO_TEXT}`,
  ];
  if (manga) lines.push("", "This image is a manga page, so it is read from right to left.", ...MANGA_RULES);
  return appendExtraPrompt(lines.join("\n"), extraPrompt);
}

// Reads the text of one image with the OCR model. Resolves with the text ("" when there is none).
export async function ocrImage(ocr, { b64, prompt, numCtx, signal, onText = () => {} }) {
  // A looping OCR reply is cut back to its first copy (see loop-guard.js).
  const result = await streamChatGuarded(ocr.backend, { model: ocr.model, prompt, images: [b64], numCtx, settings: ocr.settings }, { signal, onText });
  const reply = result.text.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").trim();
  return isNoText(reply) ? "" : reply;
}

// ---------- which models are loaded ----------
const sameModel = (a, b) => a.backend === b.backend && a.model.name === b.model.name;

// Returns use(which): makes "ocr" or "main" ready before its requests. With "one at a time" the other model is
// unloaded first; LM Studio models are (re)loaded with their Model settings (backend.prepare).
export function modelSwitcher({ main, ocr, signal, onStatus }) {
  const prepared = new Set();
  let current = null;
  return async (which) => {
    if (current === which) return;
    const target = which === "ocr" ? ocr : main;
    const other = which === "ocr" ? main : ocr;
    if (ocr?.oneAtATime && other && !sameModel(target, other)) {
      if (other.backend.unloadModel) {
        onStatus(`Unloading ${other.model.name} (one model at a time)…`);
        await other.backend.unloadModel(other.model.name);
      }
      prepared.clear();
    }
    if (!prepared.has(which) && target.backend.prepare) {
      await target.backend.prepare(target.model, target.settings, { signal, onStatus });
    }
    prepared.add(which);
    current = which;
  };
}
