// Model list helpers shared by the translation and OCR model pickers.

import { escapeHtml } from "./utils.js";

// Smallest first; models whose size the server doesn't report go last.
export const sortModels = (models) =>
  models.sort((a, b) => (a.size || Infinity) - (b.size || Infinity) || a.name.localeCompare(b.name));

// Capability icons shown in the model pickers (legend next to the "Model" label).
const CAPABILITY_ICONS = [["vision", "👁"], ["thinking", "🧠"], ["tools", "🔧"], ["moe", "🧩"], ["audio", "🔊"]];

const formatSize = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);

// "qwen2.5vl:7b · 8.3B · 6.0 GB   👁 🔧"
export function modelLabel(m) {
  const info = [m.params, m.size ? formatSize(m.size) : ""].filter(Boolean);
  const icons = CAPABILITY_ICONS.filter(([key]) => m[key]).map(([, icon]) => icon).join(" ");
  return [m.name, ...info].join(" · ") + (icons ? ` ${icons}` : "");
}

export const modelOptions = (models) => (models.length
  ? models.map((m) => `<option value="${escapeHtml(m.name)}">${escapeHtml(modelLabel(m))}</option>`).join("")
  : `<option value="">No models available</option>`);
