// PDF panel in the input card: shows the loaded PDF, the page range (default: all pages) and the output choice.

import { els, state } from "../state.js";
import { openPdf, closePdf } from "./reader.js";
import { escapeHtml, plural } from "../utils.js";
import { renderBookStyle } from "./style.js";

let onChange = () => {};

const radio = (name, value) => document.querySelector(`input[name="${name}"][value="${value}"]`);

export function initPdfPanel(handlers) {
  onChange = handlers.onChange;
  els.pdfRemove.onclick = () => { if (!state.controller) setPdf(null); };
  for (const r of document.querySelectorAll('input[name="pdfPages"], input[name="pdfOut"]')) r.onchange = onChange;
  for (const input of [els.pdfFrom, els.pdfTo]) {
    input.addEventListener("input", () => { radio("pdfPages", "range").checked = true; onChange(); });
  }
  renderBookStyle(els.pdfStyle);
}

// Opens a PDF file; resolves with an error message ("" when it worked).
export async function loadPdfFile(file) {
  try {
    setPdf(await openPdf(file));
    return "";
  } catch (e) {
    return `Couldn't open “${escapeHtml(file.name)}”: ${escapeHtml(e.message || String(e))}`;
  }
}

export function setPdf(pdf) {
  if (state.pdf && state.pdf !== pdf) closePdf(state.pdf); // free the previous document
  state.pdf = pdf;
  els.drop.classList.toggle("has-pdf", !!pdf);
  els.pdfPanel.classList.toggle("hidden", !pdf);
  if (pdf) {
    els.pdfName.textContent = pdf.name;
    els.pdfInfo.textContent = plural(pdf.pageCount, "page");
    radio("pdfPages", "all").checked = true;
    els.pdfFrom.value = 1;
    els.pdfTo.value = pdf.pageCount;
    els.pdfFrom.max = els.pdfTo.max = pdf.pageCount;
  }
  onChange();
}

export function readPdfOptions() {
  const all = radio("pdfPages", "all").checked;
  return {
    from: all ? 1 : parseInt(els.pdfFrom.value, 10),
    to: all ? state.pdf.pageCount : parseInt(els.pdfTo.value, 10),
    output: radio("pdfOut", "pdf").checked ? "pdf" : "app",
  };
}

// Validation message for the page range ("" when it's fine).
export function pdfProblem() {
  if (!state.pdf) return "";
  const { from, to } = readPdfOptions();
  return from >= 1 && to <= state.pdf.pageCount && from <= to
    ? ""
    : `Choose pages between 1 and ${state.pdf.pageCount} (the first page can't be after the last).`;
}
