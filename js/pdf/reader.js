// Reads PDFs with pdf.js (stored locally in vendor/pdfjs): page text, embedded images, and scanned pages.

import * as pdfjs from "../../vendor/pdfjs/pdf.min.mjs";
import { canvasToJpegBase64 } from "../images.js";

const VENDOR = new URL("../../vendor/pdfjs/", import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = VENDOR + "pdf.worker.min.mjs";

const MIN_IMAGE_SIDE = 120;     // smaller images are decorations (bullets, rules, small logos)
const PDF_IMAGE_SIDE = 1600;    // images sent to the model / kept in the output: enough detail, fits an 8k context
const SCANNED_TEXT_LIMIT = 20;  // a page with fewer extracted characters than this is treated as an image (scan)

export async function openPdf(file) {
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: VENDOR + "cmaps/",          // needed to extract Japanese/Chinese/Korean text correctly
    cMapPacked: true,
    standardFontDataUrl: VENDOR + "standard_fonts/",
    wasmUrl: VENDOR + "wasm/",           // JPEG 2000 / JBIG2 decoders (common in scanned books)
    iccUrl: VENDOR + "iccs/",
  });
  const doc = await task.promise;
  return { doc, task, name: file.name, pageCount: doc.numPages };
}

// Frees the document and its worker.
export function closePdf(pdf) {
  pdf?.task.destroy().catch(() => {});
}

// Returns { n, text, images: [b64], scanned, pageImage }.
// A page without a text layer (scan, illustration) is rendered whole into pageImage instead.
export async function readPage(doc, n) {
  const page = await doc.getPage(n);
  try {
    const text = await pageText(page);
    if (text.replace(/\s/g, "").length >= SCANNED_TEXT_LIMIT) {
      return { n, text, images: await pageImages(page), scanned: false, pageImage: null };
    }
    // Little or no text: render the page; it's either a scan or a page that is mostly a picture.
    const hasContent = (await page.getOperatorList()).fnArray.length > 0;
    return { n, text, images: [], scanned: hasContent, pageImage: hasContent ? await renderPage(page) : null };
  } finally {
    page.cleanup();
  }
}

// ---------- text ----------
async function pageText(page) {
  const { items } = await page.getTextContent();
  let out = "";
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    out += item.str;
    if (item.hasEOL) out += "\n";
  }
  return fixRadicals(out).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// Many PDF fonts map common kanji to look-alike "Kangxi radical" code points (⼀ ⼈ ⽇ instead of 一 人 日),
// which confuses the model. NFKC turns them back into the normal characters; only those ranges are touched.
const fixRadicals = (s) => s.replace(/[⺀-⻿⼀-⿟]/g, (c) => c.normalize("NFKC"));

// ---------- embedded images ----------
async function pageImages(page) {
  const ops = await page.getOperatorList();
  const ids = [];
  const inline = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    if (fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintImageXObjectRepeat) {
      const id = ops.argsArray[i][0];
      if (!ids.includes(id)) ids.push(id);
    } else if (fn === pdfjs.OPS.paintInlineImageXObject) {
      inline.push(ops.argsArray[i][0]);
    }
  }

  const images = [];
  for (const img of [...(await Promise.all(ids.map((id) => getImageObject(page, id)))), ...inline]) {
    if (!img || Math.max(img.width, img.height) < MIN_IMAGE_SIDE) continue;
    const canvas = imageToCanvas(img);
    if (canvas) images.push(canvasToJpegBase64(canvas, canvas.width, canvas.height, PDF_IMAGE_SIDE));
  }
  return images;
}

// Decoded image data lives in the page's object store ("g_" ids are shared between pages).
function getImageObject(page, id) {
  const store = id.startsWith("g_") ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 10000);
    try {
      store.get(id, (data) => { clearTimeout(timer); resolve(data); });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

// pdf.js gives either an ImageBitmap or raw pixels (kind 1 = 1-bit gray, 2 = RGB, 3 = RGBA).
function imageToCanvas(img) {
  const { width: w, height: h } = img;
  if (!w || !h) return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  if (img.bitmap) {
    ctx.drawImage(img.bitmap, 0, 0);
    return canvas;
  }
  if (!img.data) return null;

  const out = ctx.createImageData(w, h);
  const src = img.data;
  const dst = out.data;
  if (img.kind === 3) {
    dst.set(src.subarray(0, dst.length));
  } else if (img.kind === 2) {
    for (let i = 0, j = 0; j < dst.length; i += 3, j += 4) {
      dst[j] = src[i]; dst[j + 1] = src[i + 1]; dst[j + 2] = src[i + 2]; dst[j + 3] = 255;
    }
  } else if (img.kind === 1) {
    const rowBytes = (w + 7) >> 3;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = (src[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
        const j = (y * w + x) * 4;
        dst[j] = dst[j + 1] = dst[j + 2] = v;
        dst[j + 3] = 255;
      }
    }
  } else {
    return null;
  }
  ctx.putImageData(out, 0, 0);
  return canvas;
}

// ---------- whole page as an image ----------
async function renderPage(page) {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: PDF_IMAGE_SIDE / Math.max(base.width, base.height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvasToJpegBase64(canvas, canvas.width, canvas.height, PDF_IMAGE_SIDE);
}
