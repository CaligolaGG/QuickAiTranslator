// Prompts for translating a PDF page by page ("book mode"): translation only, no romanization or notes,
// so the reply stays about as long as the page.

import { lang } from "../config.js";

export const NO_TEXT = "NO_TEXT";
export const isNoText = (reply) => /^\W*NO_TEXT\W*$/i.test(reply.trim());

const CONTEXT_CHARS = 600; // how much of the previous page is shown for continuity

const tail = (s) => (s.length > CONTEXT_CHARS ? "…" + s.slice(-CONTEXT_CHARS) : s);

const readingHint = (src) => (src.name === "Japanese"
  ? " Japanese vertical text is read top to bottom, starting from the rightmost column."
  : "");

// Text page. `prev` = { text, translation } of the previous page, used only for continuity.
export function buildPagePrompt({ srcName, tgtName, n, text, prev }) {
  const src = lang(srcName);
  const tgt = lang(tgtName);
  const lines = [
    `You are translating a book from ${src.name} into ${tgt.name}, one page at a time.`,
    `Translate the text of page ${n} below into ${tgt.name}.`,
    "",
    "Rules:",
    `- Reply with ONLY the ${tgt.name} translation: no notes, no comments, no romanization, no original text.`,
    "- The text was extracted from a PDF: rejoin lines that were broken by the page layout into normal paragraphs, and keep real paragraph breaks and headings.",
    "- Skip running headers, footers and page numbers.",
    "- Keep names, terms and tone consistent with the previous page.",
  ];
  if (prev?.translation) {
    lines.push("", "End of the previous page, for context only (do NOT translate it again):",
      '"""', tail(prev.text), '"""', "Its translation:", '"""', tail(prev.translation), '"""');
  }
  lines.push("", `Page ${n}:`, '"""', text, '"""');
  return lines.join("\n");
}

// Page without a text layer (scanned page or full-page picture), sent as an image.
export function buildScannedPagePrompt({ srcName, tgtName, n }) {
  const src = lang(srcName);
  const tgt = lang(tgtName);
  return [
    `This image is page ${n} of a ${src.name} book being translated into ${tgt.name}.`,
    `Read all the text on the page in reading order and translate it into ${tgt.name}.${readingHint(src)}`,
    "",
    "Rules:",
    `- Reply with ONLY the ${tgt.name} translation, keeping paragraphs and headings: no notes, no comments, no romanization, no original text.`,
    "- Skip running headers, footers and page numbers.",
    `- If the page has no readable text (for example it is only a picture), reply exactly: ${NO_TEXT}`,
  ].join("\n");
}

// Image embedded in a text page: transcribe and translate any text it contains.
export function buildImageNotesPrompt({ srcName, tgtName, n }) {
  const src = lang(srcName);
  const tgt = lang(tgtName);
  return [
    `This image comes from page ${n} of a ${src.name} book being translated into ${tgt.name}.`,
    `If the image contains text (captions, labels, signs, speech bubbles…), reply in this format:${readingHint(src)}`,
    "",
    "**Text in the image**: [original text]",
    `**Translation**: [${tgt.name} translation]`,
    "",
    "Add one short note after that only if something needs explaining.",
    `If the image contains no readable text, reply exactly: ${NO_TEXT}`,
  ].join("\n");
}

// Text read from an image by the OCR model (Extract Text First): translate it, nothing else.
export function buildImageTextPrompt({ srcName, tgtName, n, text }) {
  const src = lang(srcName);
  const tgt = lang(tgtName);
  return [
    `This text was read by an OCR program from an image on page ${n} of a ${src.name} book being translated into ${tgt.name}.`,
    `Translate it into ${tgt.name}. It may contain recognition errors: silently fix obvious ones from the context.`,
    `Reply with ONLY the ${tgt.name} translation: no notes, no comments, no romanization, no original text.`,
    "",
    '"""', text, '"""',
  ].join("\n");
}
