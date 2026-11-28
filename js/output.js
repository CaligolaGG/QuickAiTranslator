// Result card: renders the (streaming) reply, response time, thinking panel, the prompt that was sent, and Copy.

import { els, state } from "./state.js";
import { cleanOutput, extractThinking } from "./prompt.js";
import { renderMarkdown } from "./markdown.js";
import { formatDuration } from "./utils.js";

const PLACEHOLDER = `<span class="placeholder">The translation will appear here.</span>`;

export function initOutput() {
  els.copy.onclick = copyResult;
}

export function renderOutput(streaming = false) {
  const clean = cleanOutput(state.rawOutput);
  renderThinking(streaming && !clean && state.thinkingStart > 0);
  if (clean) els.output.innerHTML = renderMarkdown(clean);
  else els.output.innerHTML = streaming ? "<p></p>" : `<span class="placeholder">No output.</span>`;
  if (streaming) els.output.lastElementChild?.classList.add("cursor"); // blinking caret while generating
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

// Re-renders at most once per frame while chunks are arriving.
let frame = 0;
export function scheduleRender() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; renderOutput(true); });
}

export function showPrompt(text) { els.promptView.textContent = text; }

export function resetOutput() {
  state.rawOutput = "";
  state.rawThinking = "";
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
  const text = els.output.innerText.trim();
  if (!text || !state.rawOutput) return;
  try {
    await navigator.clipboard.writeText(text);
    els.copy.textContent = "Copied";
    setTimeout(() => (els.copy.textContent = "Copy"), 1200);
  } catch {}
}
