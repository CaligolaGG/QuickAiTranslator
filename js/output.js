// Result card: renders the (streaming) reply, the prompt that was sent, and the Copy button.

import { els, state } from "./state.js";
import { cleanOutput, extractThinking } from "./prompt.js";
import { renderMarkdown } from "./markdown.js";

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
    els.thinkLabel.textContent = state.thinkingSeconds ? `Thought for ${formatSeconds(state.thinkingSeconds)}` : "Model reasoning";
  }
  if (els.thinkText.textContent !== thinking) {
    const atBottom = els.thinkText.scrollHeight - els.thinkText.scrollTop - els.thinkText.clientHeight < 24;
    els.thinkText.textContent = thinking;
    if (atBottom) els.thinkText.scrollTop = els.thinkText.scrollHeight; // follow the stream unless scrolled up
  }
}

const formatSeconds = (s) => (s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`);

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
