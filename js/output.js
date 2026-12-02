// Result card: renders the (streaming) reply, response time, thinking panel, the prompt that was sent, and Copy.

import { els, state } from "./state.js";
import { cleanOutput, extractThinking } from "./prompt.js";
import { renderMarkdown } from "./markdown.js";
import { formatDuration, escapeHtml } from "./utils.js";
import { jpegUrl } from "./images.js";
import { bookToText } from "./pdf/print.js";
import { renderBookStyle } from "./pdf/style.js";

const PLACEHOLDER = `<span class="placeholder">The translation will appear here.</span>`;

export function initOutput() {
  els.copy.onclick = copyResult;
}

export function renderOutput(streaming = false) {
  const clean = cleanOutput(state.rawOutput);
  renderOcr(false);
  renderThinking(streaming && !clean && state.thinkingStart > 0);
  if (clean) els.output.innerHTML = renderMarkdown(clean);
  else els.output.innerHTML = streaming ? "<p></p>" : `<span class="placeholder">No output.</span>`;
  if (streaming) els.output.lastElementChild?.classList.add("cursor"); // blinking caret while generating
}

// "OCR · Extracted text" panel (Extract Text First): the text the OCR model read, live while it reads.
export function renderOcr(active) {
  els.ocrBox.classList.toggle("hidden", !state.rawOcr && !active);
  els.ocrBox.classList.toggle("active", active);
  const model = state.ocrModelName ? ` · ${state.ocrModelName}` : "";
  els.ocrLabel.textContent = (active ? "Reading the text…" : "Extracted text") + model;
  if (els.ocrText.textContent !== state.rawOcr) els.ocrText.textContent = state.rawOcr;
}

// Collapsible "Thinking…" panel: live while the model reasons, then "Thought for Ns".
function renderThinking(active) {
  const thinking = (state.rawThinking || extractThinking(state.rawOutput)).trim();
  els.thinkBox.classList.toggle("hidden", !thinking && !active);
  els.thinkBox.classList.toggle("active", active);
  if (active) {
    const secs = state.thinkingStart ? Math.round((Date.now() - state.thinkingStart) / 1000) : 0;
    els.thinkLabel.textContent = secs ? `Thinking… ${secs}s` : "Thinking…";
  } else {
    els.thinkLabel.textContent = state.thinkingSeconds ? `Thought for ${formatDuration(state.thinkingSeconds)}` : "Model reasoning";
  }
  if (els.thinkText.textContent !== thinking) {
    const atBottom = els.thinkText.scrollHeight - els.thinkText.scrollTop - els.thinkText.clientHeight < 24;
    els.thinkText.textContent = thinking;
    if (atBottom) els.thinkText.scrollTop = els.thinkText.scrollHeight; // follow the stream unless scrolled up
  }
}

// ---------- translated PDF ("book") ----------
// `status` is the progress line while translating. `compact` (output = translated PDF) lists the finished
// pages instead of showing their text; the full book is still saved and can be reopened from History.
export function renderBook(book, { status = "", compact = false } = {}) {
  state.book = book;
  const head = status ? `<div class="book-status">${escapeHtml(status)}</div>` : "";
  let body;
  if (compact) {
    body = book.pages.length
      ? `<div class="book-done">Translated pages: ${book.pages.map((p) => `<span>${p.n}</span>`).join("")}</div>`
      : "";
  } else {
    body = book.pages.map(renderBookPage).join("");
  }
  els.output.innerHTML = head + body || `<span class="placeholder">No pages translated.</span>`;
  const done = book.pages.length && !state.controller;
  els.savePdf.classList.toggle("hidden", !done);
  // Font & layout can be changed here too, then "Save as PDF" again.
  if (done && els.bookStyle.classList.contains("hidden")) renderBookStyle(els.bookStyle);
  els.bookStyle.classList.toggle("hidden", !done);
}

function renderBookPage(p) {
  const images = p.images.map((img) => `
    <figure>
      <img src="${jpegUrl(img.b64)}" alt="">
      ${img.notes ? `<figcaption>${renderMarkdown(img.notes)}</figcaption>` : ""}
    </figure>`).join("");
  return `<section class="book-page">
      <div class="book-pnum">Page ${p.n}</div>
      ${p.translation ? renderMarkdown(p.translation) : ""}
      ${images ? `<div class="book-imgs">${images}</div>` : ""}
      ${p.note ? `<p class="book-note">${escapeHtml(p.note)}</p>` : ""}
    </section>`;
}

// ---------- response time ----------
// Live counter next to the "Result" title while a request runs (ticks even before the first chunk,
// e.g. while the model loads), then the total time.
let ticker = 0;

export function startTimer() {
  state.requestStart = Date.now();
  state.durationSeconds = 0;
  clearInterval(ticker);
  ticker = setInterval(renderTime, 100);
  renderTime();
}

export function stopTimer() {
  clearInterval(ticker);
  if (state.requestStart) state.durationSeconds = (Date.now() - state.requestStart) / 1000;
  state.requestStart = 0;
  renderTime();
}

export function renderTime() {
  const running = state.requestStart > 0;
  const secs = running ? (Date.now() - state.requestStart) / 1000 : state.durationSeconds;
  els.outTime.textContent = secs ? `⏱ ${formatDuration(secs)}` : "";
  els.outTime.classList.toggle("running", running);
}

// Status line shown before the reply starts (e.g. while LM Studio loads the model).
export function showStatus(text) {
  els.output.innerHTML = `<div class="book-status">${escapeHtml(text)}</div>`;
}

// Re-renders at most once per frame while chunks are arriving.
let frame = 0;
export function scheduleRender() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; renderOutput(true); });
}

export function showPrompt(text) { els.promptView.textContent = text; }

export function resetOutput() {
  state.book = null;
  els.savePdf.classList.add("hidden");
  els.bookStyle.classList.add("hidden");
  state.rawOutput = "";
  state.rawThinking = "";
  state.rawOcr = "";
  state.ocrModelName = "";
  renderOcr(false);
  state.thinkingStart = 0;
  state.thinkingSeconds = 0;
  state.durationSeconds = 0;
  renderTime();
  renderThinking(false);
  els.thinkBox.open = false;
  els.output.innerHTML = PLACEHOLDER;
  showPrompt("—");
}

async function copyResult() {
  const text = state.book ? bookToText(state.book) : els.output.innerText.trim();
  if (!text || (!state.rawOutput && !state.book)) return;
  try {
    await navigator.clipboard.writeText(text);
    els.copy.textContent = "Copied";
    setTimeout(() => (els.copy.textContent = "Copy"), 1200);
  } catch {}
}
