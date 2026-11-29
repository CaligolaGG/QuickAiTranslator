// Translates a range of PDF pages one at a time and collects the result as a "book":
// { pdfName, pageCount, range: [from, to], pages: [{ n, translation, images: [{ b64, notes }], note }] }

import { readPage } from "./reader.js";
import { buildPagePrompt, buildScannedPagePrompt, buildImageNotesPrompt, isNoText } from "./prompts.js";
import { cleanOutput, appendExtraPrompt } from "../prompt.js";

const BOOK_CONTEXT = 8192;       // tokens: page + previous page + reply (+ an image) fit comfortably
const ILLUSTRATION_CHARS = 120;  // a "scanned" page with less text than this is kept as a picture
const MAX_FAILURES = 3;          // consecutive page errors before giving up (e.g. the server stopped)

// onProgress({ n, done, total, step }) is called before each step; onPage(page) after each page.
export async function translateBook({ pdf, from, to, backend, model, settings = {}, srcName, tgtName, extraPrompt = "", signal, onProgress, onPage }) {
  const book = { pdfName: pdf.name, pageCount: pdf.pageCount, range: [from, to], pages: [], samplePrompt: "" };
  const seenImages = new Set(); // the same image on many pages (logos, ornaments) is kept once
  const total = to - from + 1;
  let prev = null;
  let failures = 0;

  const ask = async (basePrompt, images = []) => {
    const prompt = appendExtraPrompt(basePrompt, extraPrompt);
    if (!book.samplePrompt) book.samplePrompt = prompt;
    let reply = "";
    await backend.streamChat({ model, prompt, images, numCtx: BOOK_CONTEXT, settings }, {
      signal,
      onText: (chunk) => { reply += chunk; },
      onThinking: () => {},
    });
    return cleanOutput(reply);
  };

  for (let n = from; n <= to && !signal.aborted; n++) {
    const done = n - from;
    const progress = (step) => onProgress({ n, done, total, step });
    const page = { n, translation: "", images: [], note: "" };

    try {
      progress("Reading page");
      const src = await readPage(pdf.doc, n);

      if (src.scanned) {
        if (model.vision === false) {
          page.note = "Skipped: this page has no text layer (scan or picture) and the model can't read images.";
        } else {
          progress("Reading scanned page");
          const reply = await ask(buildScannedPagePrompt({ srcName, tgtName, n }), [src.pageImage]);
          if (isNoText(reply) || reply.length < ILLUSTRATION_CHARS) {
            page.images.push({ b64: src.pageImage, notes: isNoText(reply) ? "" : reply }); // mostly a picture: keep it
          } else {
            page.translation = reply;
          }
        }
      } else {
        if (src.text) {
          progress("Translating page");
          page.translation = await ask(buildPagePrompt({ srcName, tgtName, n, text: src.text, prev }));
        }
        for (const b64 of src.images) {
          if (seenImages.has(b64)) continue;
          seenImages.add(b64);
          const image = { b64, notes: "" };
          if (model.vision !== false) {
            progress("Reading image");
            const reply = await ask(buildImageNotesPrompt({ srcName, tgtName, n }), [b64]);
            if (!isNoText(reply)) image.notes = reply;
          }
          page.images.push(image);
        }
        prev = { text: src.text, translation: page.translation };
      }
      failures = 0;
    } catch (e) {
      if (e.name === "AbortError") break;
      page.note = `Error: ${e.message || e}`;
      if (++failures >= MAX_FAILURES) {
        book.pages.push(page);
        onPage(page);
        throw new Error(`Stopped after ${MAX_FAILURES} failed pages in a row: ${e.message || e}`);
      }
    }

    if (page.translation || page.images.length || page.note) {
      book.pages.push(page);
      onPage(page);
    }
  }
  return book;
}
