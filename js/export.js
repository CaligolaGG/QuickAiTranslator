// Exports a history entry as a self-contained HTML file (images embedded; opens in any browser, printable to PDF).

import { jpegUrl } from "./images.js";
import { renderMarkdown } from "./markdown.js";
import { cleanOutput } from "./prompt.js";
import { entryTitle, isManga } from "./entry.js";
import { escapeHtml, downloadFile, formatDuration } from "./utils.js";
import { downloadBookHtml } from "./pdf/print.js";

let exportCss = null;
async function loadExportCss() {
  if (exportCss === null) {
    try {
      const res = await fetch("css/export.css");
      exportCss = res.ok ? await res.text() : "";
    } catch {
      exportCss = "";
    }
  }
  return exportCss;
}

export async function exportEntry(e) {
  if (e.kind === "pdf") return downloadBookHtml(e); // translated PDF: same layout as "Save as PDF"
  const css = await loadExportCss();
  const d = new Date(e.ts);
  const title = entryTitle(e).slice(0, 60);
  const meta = [
    `${e.src} → ${e.tgt}`,
    d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" }),
    e.server ? `${e.server}: ${e.model}` : e.model,
    e.ocr && `OCR: ${e.ocr.server}: ${e.ocr.model}`,
    e.durationSeconds && `took ${formatDuration(e.durationSeconds)}`,
    e.translationOnly && "translation only",
    e.advanced && "advanced explanation",
    isManga(e) && e.images.length && "manga translation",
    e.stopped && "stopped early",
  ].filter(Boolean).join(" · ");
  const imgs = e.images.map((b64) => `<img src="${jpegUrl(b64)}" alt="">`).join("");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} – Translation</title>
<style>
${css}
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">${escapeHtml(meta)}</div>
  ${imgs ? `<section class="card"><h2>Image${e.images.length > 1 ? "s" : ""}</h2><div class="imgs">${imgs}</div></section>` : ""}
  ${e.text ? `<section class="card"><h2>Text</h2><div class="src">${escapeHtml(e.text)}</div></section>` : ""}
  ${e.ocr?.text ? `<section class="card"><h2>Extracted text (OCR)</h2><div class="src">${escapeHtml(e.ocr.text)}</div></section>` : ""}
  <section class="card"><h2>Result</h2>${renderMarkdown(cleanOutput(e.output))}</section>
  ${e.thinking ? `<details><summary>Model reasoning</summary><pre>${escapeHtml(e.thinking.trim())}</pre></details>` : ""}
  <details><summary>Prompt sent</summary><pre>${escapeHtml(e.prompt)}</pre></details>
</main>
</body>
</html>`;

  downloadFile(exportFileName(e, d), html, "text/html;charset=utf-8");
}

// translation-2026-11-28-1405-<start of the text>.html
function exportFileName(e, d) {
  const pad = (n) => String(n).padStart(2, "0");
  const slug = entryTitle(e).replace(/[\\/:*?"<>|\s]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "entry";
  return `translation-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${slug}.html`;
}
