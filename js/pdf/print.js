// Output of a translated PDF ("book"): plain text, a printable HTML book, and "Save as PDF" through the
// browser's print dialog. Browsers can't write PDFs without another library (plus large CJK fonts), but
// printing to PDF handles every script with the system fonts.
//
// Layout: a title page, then one page per source page with the translation and the page's images kept
// as they are, followed by an "Image notes" page when the images contain text.

import { jpegUrl } from "../images.js";
import { renderMarkdown } from "../markdown.js";
import { escapeHtml, downloadFile } from "../utils.js";
import { bookStyleCss } from "./style.js";

let bookCss = null;
async function loadBookCss() {
  if (bookCss === null) {
    try {
      const res = await fetch("css/book.css");
      bookCss = res.ok ? await res.text() : "";
    } catch {
      bookCss = "";
    }
  }
  return bookCss;
}

const baseName = (book) => book.pdfName.replace(/\.pdf$/i, "");
const pageRange = (book) => (book.range[0] === book.range[1] ? `page ${book.range[0]}` : `pages ${book.range[0]}–${book.range[1]}`);

// Plain-text version (Copy button).
export function bookToText(book) {
  return book.pages.map((p) => {
    const parts = [`— Page ${p.n} —`];
    if (p.translation) parts.push(p.translation);
    p.images.forEach((img, i) => { if (img.notes) parts.push(`[Image ${i + 1}]\n${img.notes}`); });
    if (p.note) parts.push(`(${p.note})`);
    return parts.join("\n\n");
  }).join("\n\n");
}

// `book` is a saved history entry (kind "pdf"): it also has src, tgt, server, model and ts.
export async function buildBookHtml(book) {
  const css = await loadBookCss();
  const meta = [
    `Translated from ${book.src} into ${book.tgt}`,
    `${pageRange(book)} of ${book.pageCount}`,
    book.server ? `${book.server}: ${book.model}` : book.model,
    new Date(book.ts).toLocaleDateString([], { dateStyle: "long" }),
    book.stopped && "stopped early",
  ].filter(Boolean).join(" · ");

  const pages = book.pages.map((p) => {
    const figures = p.images.map((img) => `<figure><img src="${jpegUrl(img.b64)}" alt=""></figure>`).join("");
    const withNotes = p.images.filter((img) => img.notes);
    const notesPage = withNotes.length
      ? `<section class="page notes"><h2>Image notes · page ${p.n}</h2>${withNotes.map((img) => `
          <div class="note"><img src="${jpegUrl(img.b64)}" alt=""><div>${renderMarkdown(img.notes)}</div></div>`).join("")}
        </section>`
      : "";
    return `<section class="page">
        <div class="pnum">${p.n}</div>
        ${p.translation ? `<div class="text">${renderMarkdown(p.translation)}</div>` : ""}
        ${figures}
        ${p.note ? `<p class="skipped">${escapeHtml(p.note)}</p>` : ""}
      </section>${notesPage}`;
  }).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(baseName(book))} (${escapeHtml(book.tgt)})</title>
<style>
${css}
/* Font & layout chosen in the app */
${bookStyleCss()}
</style>
</head>
<body>
<section class="cover">
  <h1>${escapeHtml(baseName(book))}</h1>
  <p>${escapeHtml(meta)}</p>
</section>
${pages}
</body>
</html>`;
}

// Opens the print dialog for the book; the user picks "Save as PDF".
export async function printBook(book) {
  const html = await buildBookHtml(book);
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  frame.onload = () => {
    const win = frame.contentWindow;
    const cleanup = () => setTimeout(() => frame.remove(), 1000);
    win.addEventListener("afterprint", cleanup);
    win.focus();
    win.print();
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

export async function downloadBookHtml(book) {
  downloadFile(`${baseName(book)} (${book.tgt}).html`, await buildBookHtml(book), "text/html;charset=utf-8");
}
