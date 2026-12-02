// Entry point: wires the modules together and runs translations.

import { els, state } from "./state.js";
import {
  initEditor, initServers, loadModels, currentModel, validate, showWarn, setRunning,
  readRequest, readPdfOptions, fillFromEntry, resetEditor, closeViewer, unloadEverything,
} from "./editor.js";
import {
  initOutput, renderOutput, scheduleRender, showPrompt, resetOutput, startTimer, stopTimer, renderTime, renderBook, showStatus,
  renderOcr,
} from "./output.js";
import { initHistoryPanel, loadHistory, saveEntry, setActive } from "./history-panel.js";
import { buildPrompt, cleanOutput, promptWithImageNote } from "./prompt.js";
import { loadBackends } from "./backends/index.js";
import { isManga, newEntryId } from "./entry.js";
import { escapeHtml, plural } from "./utils.js";
import { translateBook } from "./pdf/book.js";
import { printBook } from "./pdf/print.js";
import { getModelSettings } from "./model-settings.js";
import { readOcrRequest, buildOcrPrompt, ocrImage, modelSwitcher } from "./ocr.js";
import { prefs } from "./storage.js";
import { streamChatGuarded } from "./loop-guard.js";
import { romanizationJobs, buildRomanizationPrompt, pickRomanization, replaceField } from "./romanize.js";

// Unloads every loaded model (all servers) when this request uses a model the previous one didn't use (also
// across sessions), so switching models can't pile up several big models in memory and run out of it.
// Turning Extract Text First on only adds a model, so it doesn't count as a switch.
async function ejectIfSwitched(used, onStatus) {
  const keys = used.map((u) => `${u.backend.name}\n${u.model.name}`);
  let last = [];
  try { last = JSON.parse(prefs.get("lastModels", "[]")) || []; } catch {}
  prefs.set("lastModels", JSON.stringify(keys));
  if (!last.some((k) => !keys.includes(k))) return;
  onStatus("You switched model: unloading all loaded models first…");
  await unloadEverything();
}

// Text of the "Prompt sent" panel. With Extract Text First there are two requests: OCR, then translation.
function promptText(prompt, imageCount, ocr) {
  if (!ocr) return promptWithImageNote(prompt, imageCount);
  return `① OCR · ${ocr.model} (once per image)\n\n${promptWithImageNote(ocr.prompt, 1)}\n\n`
    + `② Translation · the text read above is sent as text\n\n${prompt || "—"}`;
}

// Text read from several images, labelled per image.
const joinOcr = (parts) => (parts.length === 1
  ? parts[0]
  : parts.map((t, i) => `[Image ${i + 1}]\n${t || "(no text)"}`).join("\n\n"));

async function translate() {
  state.errorMsg = "";
  validate();
  if (els.go.disabled) return;
  if (state.pdf) return translatePdf();

  const model = currentModel();
  const req = readRequest();
  const ocr = req.images.length ? readOcrRequest() : null; // Extract Text First
  const main = { backend: state.backend, model, settings: getModelSettings() };
  const promptFor = (text) => buildPrompt({
    srcName: req.src, tgtName: req.tgt, text,
    imageCount: ocr ? 0 : req.images.length, advanced: req.advanced, manga: req.manga, translationOnly: req.translationOnly,
    extraPrompt: req.extraPrompt, ocrImages: ocr ? req.images.length : 0,
  });
  const ocrInfo = ocr && {
    server: ocr.backend.name, model: ocr.model.name, prompt: buildOcrPrompt({ srcName: req.src, manga: req.manga, extraPrompt: ocr.extraPrompt }),
    extraPrompt: ocr.extraPrompt, text: "",
  };
  let prompt = ocr ? "" : promptFor(req.text);

  state.controller = new AbortController();
  const signal = state.controller.signal;
  resetOutput();
  showPrompt(promptText(prompt, req.images.length, ocrInfo));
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
  let noText = false;
  try {
    await ejectIfSwitched(ocr ? [main, ocr] : [main], showStatus);
    const use = modelSwitcher({ main, ocr, signal, onStatus: showStatus });
    if (ocr) {
      // Step 1: the OCR model reads each image; step 2 sends that text to the translation model.
      await use("ocr");
      state.ocrModelName = ocr.model.name;
      const parts = [];
      for (const b64 of req.images) {
        let live = "";
        state.rawOcr = joinOcr([...parts, live]);
        renderOcr(true);
        showStatus(`Reading the text with ${ocr.model.name}…`);
        parts.push(await ocrImage(ocr, {
          b64, prompt: ocrInfo.prompt, signal,
          onText: (chunk) => { live += chunk; state.rawOcr = joinOcr([...parts, live]); renderOcr(true); },
        }));
      }
      state.rawOcr = ocrInfo.text = parts.some(Boolean) ? joinOcr(parts) : "";
      renderOcr(false);
      if (!state.rawOcr) noText = true;
      else {
        prompt = promptFor([req.text, state.rawOcr].filter(Boolean).join("\n\n"));
        showPrompt(promptText(prompt, req.images.length, ocrInfo));
      }
    }
    if (!noText) {
      await use("main");
      renderOutput(true);
      const result = await streamChatGuarded(main.backend, { model, prompt, images: ocr ? [] : req.images, settings: main.settings }, {
        signal,
        onThinking: (chunk) => {
          if (!state.thinkingStart) state.thinkingStart = Date.now();
          state.rawThinking += chunk;
          scheduleRender();
        },
        onText: (chunk) => { endThinking(); state.rawOutput += chunk; scheduleRender(); },
      });
      finishReason = result.finishReason || "";
      if (finishReason === "repetition") state.rawOutput = result.text; // keep the first copy only

      // A Romanization field that still holds the original script is redone by a romanization-only request.
      const sourceText = ocr ? [req.text, state.rawOcr].filter(Boolean).join("\n\n") : req.images.length ? "" : req.text;
      const jobs = romanizationJobs(cleanOutput(state.rawOutput), { srcName: req.src, tgtName: req.tgt, translationOnly: req.translationOnly, sourceText });
      for (const job of jobs) {
        state.rawOutput = replaceField(cleanOutput(state.rawOutput), job.label, "_Fixing the romanization…_");
        renderOutput(true);
        let value = job.field;
        try {
          const fix = await streamChatGuarded(main.backend, { model, prompt: buildRomanizationPrompt(job), images: [], settings: main.settings }, { signal });
          value = pickRomanization(fix.text, job.field);
        } finally {
          state.rawOutput = replaceField(state.rawOutput, job.label, value);
        }
      }
    }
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
  if (finishReason === "repetition") {
    showWarn("The model started repeating itself, so it was stopped and the repeats were removed. Try again, or in ⚙ "
      + "raise the repeat penalty a little (e.g. 1.15) or lower the temperature.");
  } else if (answered && finishReason === "length" && !stopped) {
    showWarn("The reply was cut off at the maximum reply length (⚙ Model settings).");
  } else if (noText && !stopped && !failed) {
    showWarn(`The OCR model (${escapeHtml(ocr.model.name)}) found no text in the image${req.images.length > 1 ? "s" : ""}.`);
  } else if (!answered && !stopped && !failed) {
    showWarn(finishReason === "length"
      ? (state.rawThinking
        ? "The model used up its context window while thinking and never wrote an answer. Try again, or pick a model that doesn't think."
        : "The model hit its token limit before writing an answer.")
      : "The model returned an empty answer.");
  }
  if (answered) {
    await saveEntry({
      id: newEntryId(), ts: Date.now(), ...req, prompt, output: state.rawOutput, stopped, ...(ocrInfo && { ocr: ocrInfo }),
      thinking: state.rawThinking, thinkingSeconds: state.thinkingSeconds, durationSeconds: state.durationSeconds,
    });
  }
}

// PDF ("book mode"): pages are translated one by one, translation only, and saved as one history entry.
async function translatePdf() {
  const model = currentModel();
  const req = readRequest();
  const ocr = readOcrRequest(); // Extract Text First: scanned pages and images are read by the OCR model
  const main = { backend: state.backend, model, settings: getModelSettings() };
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
  const signal = state.controller.signal;
  try {
    const onStatus = (text) => renderBook(partial, { status: text, compact });
    await ejectIfSwitched(ocr ? [main, ocr] : [main], onStatus);
    book = await translateBook({
      pdf, from, to, backend: main.backend, model, settings: main.settings,
      srcName: req.src, tgtName: req.tgt, extraPrompt: req.extraPrompt,
      ocr, use: modelSwitcher({ main, ocr, signal, onStatus }),
      signal,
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
    ...(ocr && { ocr: { server: ocr.backend.name, model: ocr.model.name, prompt: book.ocrPrompt || "", extraPrompt: ocr.extraPrompt } }),
  };
  const summary = `${plural(pages.length, "page")} translated${stopped ? " (stopped)" : ""}.`;
  renderBook(entry, { status: compact ? `${summary} Use “Save as PDF” in the print dialog.` : summary, compact });
  showPrompt(bookPromptText(entry));
  await saveEntry(entry);
  if (compact) printBook(entry);
}

function bookPromptText(e) {
  const example = e.prompt ? `Example (first translation request):\n\n${e.prompt}` : "—";
  return e.ocr ? `① OCR · ${e.ocr.model} (scanned pages and images)\n\n${e.ocr.prompt}\n\n② ${example}` : example;
}

function openBookEntry(e) {
  renderBook(e, { status: `${e.pdfName} · ${plural(e.pages.length, "page")} translated${e.stopped ? " (stopped)" : ""}` });
  showPrompt(bookPromptText(e));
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
  state.rawOcr = e.ocr?.text || "";
  state.ocrModelName = e.ocr?.model || "";
  state.thinkingSeconds = e.thinkingSeconds || 0;
  state.durationSeconds = e.durationSeconds || 0; // older entries have no time
  renderTime();
  renderOutput(false);
  showPrompt(promptText(e.prompt, e.images.length, e.ocr));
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
