// Minimal Markdown renderer for model replies: paragraphs, headings, bold/italic/code, and lists.

import { escapeHtml } from "./utils.js";

function inline(s) {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*?)\*(?!\*)/g, "$1<em>$2</em>");
}

// Lists keep the model's own markers ("1.", "-") and indentation, so mixed/nested lists render sensibly.
function renderList(items) {
  const base = Math.min(...items.map((i) => i.indent));
  const rows = items.map((i) => {
    const level = Math.min(4, Math.round((i.indent - base) / 2));
    const marker = /\d/.test(i.marker) ? escapeHtml(i.marker) : "•";
    return `<div class="li" style="padding-left:${1.6 + level * 1.3}em">`
      + `<span class="mk" style="left:${level * 1.3}em">${marker}</span>${inline(i.text)}</div>`;
  });
  return `<div class="md-list">${rows.join("")}</div>`;
}

export function renderMarkdown(src) {
  const out = [];
  let para = [];
  let list = null;
  const flushPara = () => { if (para.length) { out.push(`<p>${para.map(inline).join("<br>")}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(renderList(list)); list = null; } };

  for (const raw of src.split("\n")) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = line.match(/^#{1,6}\s+(.*)/))) { flushPara(); flushList(); out.push(`<h4>${inline(m[1])}</h4>`); continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushPara(); flushList(); continue; } // horizontal rule: skip
    if ((m = line.match(/^(\s*)([-*•]|\d+[.)])\s+(.*)/))) {
      flushPara();
      (list ||= []).push({ indent: m[1].replace(/\t/g, "  ").length, marker: m[2], text: m[3] });
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return out.join("");
}
