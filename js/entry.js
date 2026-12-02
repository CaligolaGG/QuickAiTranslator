// Helpers describing a saved history entry:
// { id, ts, server, model, src, tgt, translationOnly, advanced, manga, text, images: [b64], prompt, output, stopped,
//   thinking, thinkingSeconds, durationSeconds }  (thinking: the model's reasoning, only for thinking models;
//   durationSeconds: total response time; ocr: { server, model, prompt, text } when Extract Text First was on)
// Translated PDFs have kind: "pdf" plus { pdfName, pageCount, range: [from, to],
//   pages: [{ n, translation, images: [{ b64, notes }], note }] } (text "", images [], output "").

import { plural } from "./utils.js";

// Entries saved by the short-lived "Left → right reading" switch stored ltr:false for manga mode.
export const isManga = (e) => !!(e.manga ?? e.ltr === false);

export function entryTitle(e) {
  if (e.kind === "pdf") return e.pdfName;
  const text = (e.text || "").replace(/\s+/g, " ").trim();
  return text || plural(e.images.length, "image");
}

// "14:05" for today, "28 Nov 14:05" otherwise.
export function shortDate(ts) {
  const d = new Date(ts);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
}

export const newEntryId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
