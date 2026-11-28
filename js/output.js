// Result card: renders the (streaming) reply, the prompt that was sent, and the Copy button.

import { els, state } from "./state.js";
import { cleanOutput } from "./prompt.js";
import { renderMarkdown } from "./markdown.js";

const PLACEHOLDER = `<span class="placeholder">The translation will appear here.</span>`;

export function initOutput() {
  els.copy.onclick = copyResult;
}

export function renderOutput(streaming = false) {
  const clean = cleanOutput(state.rawOutput);
  if (clean) els.output.innerHTML = renderMarkdown(clean);
  else els.output.innerHTML = streaming ? "<p></p>" : `<span class="placeholder">No output.</span>`;
  if (streaming) els.output.lastElementChild?.classList.add("cursor"); // blinking caret while generating
}

// Re-renders at most once per frame while chunks are arriving.
let frame = 0;
export function scheduleRender() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; renderOutput(true); });
}

export function showPrompt(text) { els.promptView.textContent = text; }

export function resetOutput() {
  state.rawOutput = "";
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
