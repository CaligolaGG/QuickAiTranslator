// Entry point: wires the modules together and runs translations.

import { els, state } from "./state.js";
import {
  initEditor, initServers, loadModels, currentModel, validate, showWarn, setRunning,
  readRequest, fillFromEntry, resetEditor, closeViewer,
} from "./editor.js";
import {
  initOutput, renderOutput, scheduleRender, showPrompt, resetOutput, startTimer, stopTimer, renderTime,
} from "./output.js";
import { initHistoryPanel, loadHistory, saveEntry, setActive } from "./history-panel.js";
import { buildPrompt, cleanOutput, promptWithImageNote } from "./prompt.js";
import { loadBackends } from "./backends/index.js";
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

  state.controller = new AbortController();
  resetOutput();
  showPrompt(promptWithImageNote(prompt, req.images.length));
  setActive(null);
  setRunning(true);
  startTimer();
  renderOutput(true);

  let stopped = false;
  let failed = false;
  let finishReason = "";
  const endThinking = () => {
    if (state.thinkingStart && !state.thinkingSeconds) state.thinkingSeconds = (Date.now() - state.thinkingStart) / 1000;
  };
  try {
    ({ finishReason } = await state.backend.streamChat({ model, prompt, images: req.images }, {
      signal: state.controller.signal,
      onThinking: (chunk) => {
        if (!state.thinkingStart) state.thinkingStart = Date.now();
        state.rawThinking += chunk;
        scheduleRender();
      },
      onText: (chunk) => { endThinking(); state.rawOutput += chunk; scheduleRender(); },
    }) || {});
  } catch (e) {
    if (e.name === "AbortError") stopped = true;
    else { failed = true; showWarn(`Error: ${escapeHtml(e.message || String(e))}`); }
  } finally {
    endThinking();
    stopTimer();
    state.controller = null;
    setRunning(false);
    renderOutput(false);
  }

  const answered = !!cleanOutput(state.rawOutput);
  if (!answered && !stopped && !failed) {
    showWarn(finishReason === "length"
      ? (state.rawThinking
        ? "The model used up its context window while thinking and never wrote an answer. Try again, or pick a model that doesn't think."
        : "The model hit its token limit before writing an answer.")
      : "The model returned an empty answer.");
  }
  if (answered) {
    await saveEntry({
      id: newEntryId(), ts: Date.now(), ...req, prompt, output: state.rawOutput, stopped,
      thinking: state.rawThinking, thinkingSeconds: state.thinkingSeconds, durationSeconds: state.durationSeconds,
    });
  }
}

function openEntry(e) {
  if (state.controller) return; // don't switch while a translation is running
  fillFromEntry(e, isManga(e));
  resetOutput();
  state.rawOutput = e.output;
  state.rawThinking = e.thinking || "";
  state.thinkingSeconds = e.thinkingSeconds || 0;
  state.durationSeconds = e.durationSeconds || 0; // older entries have no time
  renderTime();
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

loadHistory();
els.text.focus();

const { backends, error } = await loadBackends();
state.configError = error;
initServers(backends);
loadModels();
