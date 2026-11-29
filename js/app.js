// Entry point: wires the modules together and runs translations.

import { els, state } from "./state.js";
import {
  initEditor, initServers, loadModels, currentModel, validate, showWarn, setRunning,
  readRequest, readPdfOptions, fillFromEntry, resetEditor, closeViewer,
} from "./editor.js";
import {
  initOutput, renderOutput, scheduleRender, showPrompt, resetOutput, startTimer, stopTimer, renderTime, renderBook, showStatus,
} from "./output.js";
import { initHistoryPanel, loadHistory, saveEntry, setActive } from "./history-panel.js";
import { buildPrompt, cleanOutput, promptWithImageNote } from "./prompt.js";
import { loadBackends } from "./backends/index.js";
import { isManga, newEntryId } from "./entry.js";
import { escapeHtml, plural } from "./utils.js";
import { translateBook } from "./pdf/book.js";
import { printBook } from "./pdf/print.js";
import { getModelSettings } from "./model-settings.js";

// Loads the model with the Model settings first where the server supports it (LM Studio).
async function prepareModel(model, settings, onStatus) {
  if (!state.backend.prepare) return;
  await state.backend.prepare(model, settings, { signal: state.controller.signal, onStatus });
}

async function translate() {
  state.errorMsg = "";
  validate();
  if (els.go.disabled) return;
  if (state.pdf) return translatePdf();

  const model = currentModel();
  const req = readRequest();
  const prompt = buildPrompt({
    srcName: req.src, tgtName: req.tgt, text: req.text,
    imageCount: req.images.length, advanced: req.advanced, manga: req.manga, translationOnly: req.translationOnly,
    extraPrompt: req.extraPrompt,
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
  const settings = getModelSettings();
  try {
    await prepareModel(model, settings, (text) => showStatus(text));
    renderOutput(true);
    ({ finishReason } = await state.backend.streamChat({ model, prompt, images: req.images, settings }, {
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

// PDF ("book mode"): pages are translated one by one, translation only, and saved as one history entry.
async function translatePdf() {
  const model = currentModel();
  const req = readRequest();
  const { from, to, output } = readPdfOptions();
  const compact = output === "pdf";
  const pdf = state.pdf;

  state.controller = new AbortController();
  resetOutput();
  setActive(null);
  setRunning(true);
  startTimer();
  const partial = { pdfName: pdf.name, pageCount: pdf.pageCount, range: [from, to], pages: [] };
  let status = "Starting…";
  renderBook(partial, { status, compact });

  let book = partial;
  let stopped = false;
  const settings = getModelSettings();
  try {
    await prepareModel(model, settings, (text) => renderBook(partial, { status: text, compact }));
    book = await translateBook({
      pdf, from, to, backend: state.backend, model, settings,
      srcName: req.src, tgtName: req.tgt, extraPrompt: req.extraPrompt,
      signal: state.controller.signal,
      onProgress: ({ n, done, total, step }) => {
        status = `${step} ${n} · ${done + 1} of ${total}…`;
        renderBook(partial, { status, compact });
      },
      onPage: (page) => {
        partial.pages.push(page);
        renderBook(partial, { status, compact });
      },
    });
    stopped = state.controller.signal.aborted;
  } catch (e) {
    if (e.name !== "AbortError") showWarn(`Error: ${escapeHtml(e.message || String(e))}`);
  } finally {
    stopped ||= state.controller.signal.aborted;
    stopTimer();
    state.controller = null;
    setRunning(false);
  }

  const pages = book.pages.length ? book.pages : partial.pages;
  if (!pages.length) {
    renderBook(partial, { status: stopped ? "Stopped." : "" });
    return;
  }
  const entry = {
    id: newEntryId(), ts: Date.now(), kind: "pdf", ...req, text: "", images: [],
    pdfName: pdf.name, pageCount: pdf.pageCount, range: [from, to], pages,
    prompt: book.samplePrompt || "", output: "", stopped, durationSeconds: state.durationSeconds,
  };
  const summary = `${plural(pages.length, "page")} translated${stopped ? " (stopped)" : ""}.`;
  renderBook(entry, { status: compact ? `${summary} Use “Save as PDF” in the print dialog.` : summary, compact });
  showPrompt(entry.prompt ? `Example (first request):\n\n${entry.prompt}` : "—");
  await saveEntry(entry);
  if (compact) printBook(entry);
}

function openBookEntry(e) {
  renderBook(e, { status: `${e.pdfName} · ${plural(e.pages.length, "page")} translated${e.stopped ? " (stopped)" : ""}` });
  showPrompt(e.prompt ? `Example (first request):\n\n${e.prompt}` : "—");
}

function openEntry(e) {
  if (state.controller) return; // don't switch while a translation is running
  fillFromEntry(e, isManga(e));
  resetOutput();
  if (e.kind === "pdf") {
    state.durationSeconds = e.durationSeconds || 0;
    renderTime();
    openBookEntry(e);
    setActive(e.id);
    return;
  }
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
els.savePdf.onclick = () => { if (state.book?.ts) printBook(state.book); };

loadHistory();
els.text.focus();

const { backends, error } = await loadBackends();
state.configError = error;
initServers(backends);
loadModels();
