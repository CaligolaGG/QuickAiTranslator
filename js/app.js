// Entry point: wires the modules together and runs translations.

import { els, state } from "./state.js";
import {
  initEditor, loadModels, currentModel, validate, showWarn, setRunning,
  readRequest, fillFromEntry, resetEditor, closeViewer,
} from "./editor.js";
import { initOutput, renderOutput, scheduleRender, showPrompt, resetOutput } from "./output.js";
import { initHistoryPanel, loadHistory, saveEntry, setActive } from "./history-panel.js";
import { buildPrompt, cleanOutput, promptWithImageNote } from "./prompt.js";
import { streamChat } from "./ollama.js";
import { isManga, newEntryId } from "./entry.js";
import { escapeHtml } from "./utils.js";

async function translate() {
  state.errorMsg = "";
  validate();
  if (els.go.disabled) return;

  const model = currentModel();
  const req = readRequest();
  const prompt = buildPrompt({
    srcName: req.src, tgtName: req.tgt, text: req.text,
    imageCount: req.images.length, advanced: req.advanced, manga: req.manga, translationOnly: req.translationOnly,
  });
  showPrompt(promptWithImageNote(prompt, req.images.length));

  const message = { role: "user", content: prompt };
  if (req.images.length) message.images = req.images;
  const body = { model: model.name, messages: [message] };
  if (model.thinking) body.think = false; // faster, and keeps the output clean

  state.controller = new AbortController();
  state.rawOutput = "";
  setActive(null);
  setRunning(true);
  renderOutput(true);

  let stopped = false;
  try {
    await streamChat(body, {
      signal: state.controller.signal,
      onText: (chunk) => { state.rawOutput += chunk; scheduleRender(); },
    });
  } catch (e) {
    if (e.name === "AbortError") stopped = true;
    else showWarn(`Error: ${escapeHtml(e.message || String(e))}`);
  } finally {
    state.controller = null;
    setRunning(false);
    renderOutput(false);
  }

  if (cleanOutput(state.rawOutput)) {
    await saveEntry({ id: newEntryId(), ts: Date.now(), ...req, prompt, output: state.rawOutput, stopped });
  }
}

function openEntry(e) {
  if (state.controller) return; // don't switch while a translation is running
  fillFromEntry(e, isManga(e));
  state.rawOutput = e.output;
  renderOutput(false);
  showPrompt(promptWithImageNote(e.prompt, e.images.length));
  setActive(e.id);
}

function newTranslation() {
  if (state.controller) return;
  resetEditor();
  resetOutput();
  setActive(null);
}

function initShortcuts() {
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); translate(); }
    if (e.key === "Escape") closeViewer();
  });
}

// ---------- start ----------
initEditor();
initOutput();
initHistoryPanel({ onOpen: openEntry });
initShortcuts();
els.go.onclick = translate;
els.stop.onclick = () => state.controller?.abort();
els.clear.onclick = newTranslation;

loadModels();
loadHistory();
els.text.focus();
