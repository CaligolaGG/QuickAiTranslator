// Font & layout of the translated PDF (print / "Save as PDF" and the HTML export). Saved in localStorage.
// The fields are rendered into every container passed to renderBookStyle(): the PDF panel (set it up before
// translating) and the result card (change it later and "Save as PDF" again).

import { prefs } from "../storage.js";
import { escapeHtml } from "../utils.js";

const FONTS = {
  serif: { label: "Serif (Georgia · Yu Mincho)", css: 'Georgia, "Times New Roman", "Yu Mincho", "Noto Serif JP", "Noto Serif CJK JP", serif' },
  book: { label: "Book serif (Palatino · Yu Mincho)", css: '"Palatino Linotype", "Book Antiqua", Palatino, "Yu Mincho", "Noto Serif JP", serif' },
  sans: { label: "Sans-serif (Segoe UI · Yu Gothic)", css: '"Segoe UI", system-ui, "Yu Gothic UI", "Yu Gothic", "Noto Sans JP", sans-serif' },
  humanist: { label: "Humanist (Calibri · Meiryo)", css: 'Calibri, Candara, "Meiryo", "Noto Sans JP", sans-serif' },
  mono: { label: "Monospace (Consolas · MS Gothic)", css: 'Consolas, "Cascadia Mono", "MS Gothic", monospace' },
  custom: { label: "Custom…", css: "" },
};

const PAGE_SIZES = { auto: "Printer default", A4: "A4", A5: "A5 (book)", B5: "B5", letter: "Letter" };

const FIELDS = [
  { key: "font", label: "Font", type: "select", options: Object.fromEntries(Object.entries(FONTS).map(([k, f]) => [k, f.label])), def: "serif" },
  { key: "customFont", label: "Custom font name", type: "text", def: "", placeholder: "e.g. Garamond", showIf: (s) => s.font === "custom" },
  { key: "size", label: "Size (pt)", type: "number", def: 11.5, min: 7, max: 24, step: 0.5 },
  { key: "weight", label: "Weight", type: "select", options: { 300: "Light", 400: "Regular", 500: "Medium", 700: "Bold" }, def: "400" },
  { key: "lineHeight", label: "Line spacing", type: "number", def: 1.6, min: 1, max: 3, step: 0.1 },
  { key: "align", label: "Alignment", type: "select", options: { justify: "Justified", left: "Left" }, def: "justify" },
  { key: "indent", label: "First-line indent (em)", type: "number", def: 0, min: 0, max: 5, step: 0.5 },
  { key: "spacing", label: "Paragraph spacing (em)", type: "number", def: 0.8, min: 0, max: 3, step: 0.1 },
  { key: "pageSize", label: "Page size", type: "select", options: PAGE_SIZES, def: "auto" },
  { key: "margin", label: "Margins (mm)", type: "number", def: 18, min: 5, max: 40, step: 1 },
  { key: "pageNumbers", label: "Show original page numbers", type: "bool", def: true },
];

const PREF_KEY = "bookStyle";
const containers = new Set();

export function getBookStyle() {
  let saved = {};
  try { saved = JSON.parse(prefs.get(PREF_KEY, "{}")) || {}; } catch {}
  return Object.fromEntries(FIELDS.map((f) => [f.key, f.key in saved ? saved[f.key] : f.def]));
}

function saveBookStyle(style) {
  prefs.set(PREF_KEY, JSON.stringify(style));
}

// Font names typed by the user end up in CSS: keep only safe characters.
const cleanFontName = (name) => String(name || "").replace(/[^\p{L}\p{N} _.-]/gu, "").trim();

function fontStack(style) {
  if (style.font === "custom") {
    const name = cleanFontName(style.customFont);
    return name ? `"${name}", ${FONTS.serif.css}` : FONTS.serif.css;
  }
  return (FONTS[style.font] || FONTS.serif).css;
}

const num = (v, def, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

// CSS appended after css/book.css.
export function bookStyleCss(style = getBookStyle()) {
  const size = num(style.size, 11.5, 7, 24);
  const margin = num(style.margin, 18, 5, 40);
  const pageSize = PAGE_SIZES[style.pageSize] && style.pageSize !== "auto" ? `size: ${style.pageSize};` : "";
  return `
@page { ${pageSize} margin: ${margin}mm; }
body { font-family: ${fontStack(style)}; font-size: ${size}pt; line-height: ${num(style.lineHeight, 1.6, 1, 3)}; font-weight: ${num(style.weight, 400, 100, 900)}; }
.text p { text-align: ${style.align === "left" ? "left" : "justify"}; text-indent: ${num(style.indent, 0, 0, 5)}em; margin: 0 0 ${num(style.spacing, 0.8, 0, 3)}em; }
.text h4 { font-size: ${(size * 1.15).toFixed(1)}pt; text-indent: 0; }
${style.pageNumbers === false ? ".pnum { display: none; }" : ""}`;
}

// ---------- panel ----------
export function renderBookStyle(container) {
  containers.add(container);
  const style = getBookStyle();
  const open = container.querySelector("details")?.open || false;
  container.innerHTML = `
    <details class="book-style" ${open ? "open" : ""}>
      <summary>Font &amp; layout of the translated PDF</summary>
      <div class="bs-grid">${FIELDS.filter((f) => !f.showIf || f.showIf(style)).map((f) => fieldHtml(f, style[f.key])).join("")}</div>
      <div class="bs-foot">
        <p class="bs-sample" style="${escapeHtml(sampleStyle(style))}">The station was always full of people in the morning. 朝の駅はいつも人でいっぱいだった。</p>
        <button class="link-btn" data-reset>Reset to defaults</button>
      </div>
    </details>`;

  container.querySelectorAll("[data-key]").forEach((input) => {
    input.addEventListener(input.type === "checkbox" || input.tagName === "SELECT" ? "change" : "input", () => {
      const f = FIELDS.find((x) => x.key === input.dataset.key);
      const next = getBookStyle();
      next[f.key] = f.type === "bool" ? input.checked : f.type === "number" ? (input.value === "" ? f.def : Number(input.value)) : input.value;
      saveBookStyle(next);
      if (f.key === "font") return refreshAll(); // shows / hides the custom font field
      updateSample(container, next);
      // Keep the other copy (PDF panel / result card) in sync without disturbing the field being typed in.
      for (const c of containers) if (c !== container && c.isConnected) renderBookStyle(c);
    });
  });
  container.querySelector("[data-reset]").onclick = () => { prefs.set(PREF_KEY, "{}"); refreshAll(); };
}

function refreshAll() {
  for (const c of containers) if (c.isConnected) renderBookStyle(c);
}

function updateSample(container, style) {
  const sample = container.querySelector(".bs-sample");
  if (sample) sample.setAttribute("style", sampleStyle(style));
}

// Live preview of the font settings (page size and margins only apply when printing).
function sampleStyle(style) {
  return `font-family: ${fontStack(style)}; font-size: ${num(style.size, 11.5, 7, 24)}pt; `
    + `line-height: ${num(style.lineHeight, 1.6, 1, 3)}; font-weight: ${num(style.weight, 400, 100, 900)}; `
    + `text-align: ${style.align === "left" ? "left" : "justify"}; text-indent: ${num(style.indent, 0, 0, 5)}em;`;
}

function fieldHtml(f, value) {
  if (f.type === "bool") {
    return `<label class="bs-field bs-bool"><input type="checkbox" data-key="${f.key}" ${value ? "checked" : ""}> ${escapeHtml(f.label)}</label>`;
  }
  let control;
  if (f.type === "select") {
    control = `<select data-key="${f.key}">${Object.entries(f.options).map(([v, label]) =>
      `<option value="${escapeHtml(v)}" ${String(v) === String(value) ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select>`;
  } else {
    const attrs = f.type === "number" ? `type="number" min="${f.min}" max="${f.max}" step="${f.step}"` : `type="text" placeholder="${escapeHtml(f.placeholder || "")}"`;
    control = `<input ${attrs} data-key="${f.key}" value="${escapeHtml(String(value ?? ""))}">`;
  }
  return `<label class="bs-field"><span>${escapeHtml(f.label)}</span>${control}</label>`;
}
