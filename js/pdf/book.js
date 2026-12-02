// Translates a range of PDF pages one at a time and collects the result as a "book":
// { pdfName, pageCount, range: [from, to], pages: [{ n, translation, images: [{ b64, notes }], note }] }

import { readPage } from "./reader.js";
import { buildPagePrompt, buildScannedPagePrompt, buildImageNotesPrompt, buildImageTextPrompt, isNoText } from "./prompts.js";
import { cleanOutput, appendExtraPrompt } from "../prompt.js";
import { buildOcrPrompt, ocrImage } from "../ocr.js";
import { streamChatGuarded } from "../loop-guard.js";

const BOOK_CONTEXT = 8192;       // tokens: page + previous page + reply (+ an image) fit comfortably
const ILLUSTRATION_CHARS = 120;  // a "scanned" page with less text than this is kept as a picture
const MAX_FAILURES = 3;          // consecutive page errors before giving up (e.g. the server stopped)
const OCR_ILLUSTRATION_CHARS = 60; // same idea for the original text read by an OCR model

// Short key for an image (its OCR result is cached by it; the same image can appear on many pages).
function imageKey(b64) {
  let h = 2166136261;
  for (let i = 0; i < b64.length; i++) h = Math.imul(h ^ b64.charCodeAt(i), 16777619);
  return `${(h >>> 0).toString(36)}:${b64.length}`;
}

// onProgress({ n, done, total, step }) is called before each step; onPage(page) after each page.
// ocr (Extract Text First): { backend, model, settings, oneAtATime } reads scanned pages and images; the model
// translates the text it read. use("ocr" | "main") makes a model ready (see modelSwitcher in ocr.js). With
// "one at a time", every page is read by the OCR model first, then everything is translated.
export async function translateBook({
  pdf, from, to, backend, model, settings = {}, srcName, tgtName, extraPrompt = "", signal, onProgress, onPage,
  ocr = null, use = async () => {},
}) {
  const book = { pdfName: pdf.name, pageCount: pdf.pageCount, range: [from, to], pages: [], samplePrompt: "" };
  const seenImages = new Set(); // the same image on many pages (logos, ornaments) is kept once
  const total = to - from + 1;
  let prev = null;
  let failures = 0;
  let looped = false; // the model got stuck repeating itself on this page (the repeats were removed)

  const ask = async (basePrompt, images = []) => {
    const prompt = appendExtraPrompt(basePrompt, extraPrompt);
    if (!book.samplePrompt) book.samplePrompt = prompt;
    const { text, finishReason } = await streamChatGuarded(backend, { model, prompt, images, numCtx: BOOK_CONTEXT, settings }, { signal });
    if (finishReason === "repetition") looped = true;
    return cleanOutput(text);
  };

  // ---------- Extract Text First ----------
  const ocrPrompt = buildOcrPrompt({ srcName, extraPrompt: ocr?.extraPrompt });
  const ocrCache = new Map(); // key → text read ("" = none)
  let ocrPassDone = false;    // one at a time: the OCR model isn't loaded any more
  const extract = async (key, b64) => {
    if (!ocrCache.has(key)) {
      if (ocrPassDone) return "";
      await use("ocr");
      ocrCache.set(key, await ocrImage(ocr, { b64, prompt: ocrPrompt, numCtx: BOOK_CONTEXT, signal }));
    }
    return ocrCache.get(key);
  };
  const askMain = async (prompt, images) => { await use("main"); return ask(prompt, images); };
  const canSee = ocr ? ocr.model.vision !== false : model.vision !== false;

  if (ocr?.oneAtATime) {
    let failures = 0;
    for (let n = from; n <= to && !signal.aborted; n++) {
      onProgress({ n, done: n - from, total, step: "Reading text (OCR) on page" });
      try {
        const src = await readPage(pdf.doc, n);
        if (src.scanned) await extract(`page:${n}`, src.pageImage);
        else for (const b64 of src.images) await extract(imageKey(b64), b64);
        failures = 0;
      } catch (e) {
        if (e.name === "AbortError") break;
        if (++failures >= MAX_FAILURES) throw new Error(`OCR stopped after ${MAX_FAILURES} failed pages in a row: ${e.message || e}`);
      }
    }
    ocrPassDone = true;
  }
  if (ocr) book.ocrPrompt = ocrPrompt;

  // Text read from an image by the OCR model → "**Text in the image** / **Translation**" notes.
  async function imageTextNotes(text, n) {
    const translation = await askMain(buildImageTextPrompt({ srcName, tgtName, n, text }));
    return `**Text in the image**: ${text}\n**Translation**: ${translation}`;
  }

  if (!ocr) await use("main");
  for (let n = from; n <= to && !signal.aborted; n++) {
    const done = n - from;
    const progress = (step) => onProgress({ n, done, total, step });
    const page = { n, translation: "", images: [], note: "" };
    looped = false;

    try {
      progress("Reading page");
      const src = await readPage(pdf.doc, n);

      if (src.scanned && ocr) {
        if (!canSee) {
          page.note = "Skipped: this page has no text layer (scan or picture) and the OCR model can't read images.";
        } else {
          progress("Reading scanned page (OCR)");
          const text = await extract(`page:${n}`, src.pageImage);
          if (text.length >= OCR_ILLUSTRATION_CHARS) {
            progress("Translating page");
            page.translation = await askMain(buildPagePrompt({ srcName, tgtName, n, text, prev }));
            prev = { text, translation: page.translation };
          } else {
            const image = { b64: src.pageImage, notes: "" }; // mostly a picture: keep it
            if (text) image.notes = await imageTextNotes(text, n);
            page.images.push(image);
          }
        }
      } else if (src.scanned) {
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
          page.translation = await askMain(buildPagePrompt({ srcName, tgtName, n, text: src.text, prev }));
        }
        for (const b64 of src.images) {
          if (seenImages.has(b64)) continue;
          seenImages.add(b64);
          const image = { b64, notes: "" };
          if (ocr && canSee) {
            progress("Reading image (OCR)");
            const text = await extract(imageKey(b64), b64);
            if (text) { progress("Translating image text"); image.notes = await imageTextNotes(text, n); }
          } else if (!ocr && model.vision !== false) {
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

    if (looped && !page.note) page.note = "The model started repeating itself on this page: it was stopped and the repeats were removed.";
    if (page.translation || page.images.length || page.note) {
      book.pages.push(page);
      onPage(page);
    }
  }
  return book;
}
