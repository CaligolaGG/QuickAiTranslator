// Builds the prompt sent to the model and tidies up its reply.

import { lang } from "./config.js";
import { plural } from "./utils.js";

export const NOTES_LABEL = "Extra explanations and notes";

export const MANGA_RULES = [
  "Reading order rules:",
  "1. Panels are read from the TOP of the page to the BOTTOM; panels side by side in the same row are read from right to left. The top panel always comes before the bottom panel.",
  "2. Inside each panel, the speech bubble that is further to the RIGHT is read FIRST, then the ones to its left.",
  "3. Vertical text columns are read top to bottom, starting from the rightmost column.",
];

// The user's "Extra prompt" goes at the very end of every prompt (text, image and PDF pages).
export function appendExtraPrompt(prompt, extra) {
  const text = (extra || "").trim();
  return text ? `${prompt}\n\nAdditional instructions:\n${text}` : prompt;
}

// ocrImages > 0: the text was read from that many images by an OCR model ("Extract Text First").
export function buildPrompt({ srcName, tgtName, text, imageCount: n, advanced, manga = false, translationOnly = false, extraPrompt = "", ocrImages = 0 }) {
  return appendExtraPrompt(buildBasePrompt({ srcName, tgtName, text, imageCount: n, advanced, manga, translationOnly, ocrImages }), extraPrompt);
}

function buildBasePrompt({ srcName, tgtName, text, imageCount: n, advanced, manga, translationOnly, ocrImages }) {
  const src = lang(srcName);
  const tgt = lang(tgtName);
  // Translation only: never romanize, and skip the transcription for typed text (it would just repeat the
  // input); with images the transcription stays, since it shows what the model read.
  const romOrig = !src.latin && !translationOnly;  // romanize the original text
  const romTrans = !tgt.latin && !translationOnly; // romanize the translation
  const both = romOrig && romTrans;
  // With Extract Text First the OCR text is already shown in its own panel, so it's never repeated either.
  const transcribe = !ocrImages && !(translationOnly && !n);

  let subject;
  if (n && text) subject = `the image${n > 1 ? "s" : ""} and the text`;
  else if (n) subject = n > 1 ? "the images" : "the image";
  else subject = "the text";

  // Reply fields, in output order.
  const fields = [];
  if (transcribe) fields.push(["Transcripted text", `[original ${src.name} text]`]);
  if (romOrig) fields.push([both ? "Romanization (original)" : "Romanization", `[romanization of the original ${src.name} text]`]);
  fields.push(["Translation", `[translation of the text given, written in ${tgt.name}${tgt.latin ? "" : " script"}]`]);
  if (romTrans) fields.push([both ? "Romanization (translation)" : "Romanization", `[romanization of the ${tgt.name} translation]`]);

  const asked = transcribe ? ["the original text"] : [];
  if (romOrig) asked.push("the romanization of the original text");
  asked.push("the translation");
  if (romTrans) asked.push("the romanization of the translation");

  const lines = [
    `using ${subject} i shared with you`,
    `give me ${asked.length > 1 ? `${asked.slice(0, -1).join(", ")} and ` : ""}${asked[asked.length - 1]}`,
    `The original text is in ${src.name}; translate it into ${tgt.name}. The **Translation** field must contain only the ${tgt.name} translation.`,
  ];
  // Models sometimes romanized the first line and then pasted the original script for the rest.
  if (romOrig) lines.push(`Romanize the ${src.name} original text using ${src.rom}: every line of it, one romanization line per line of text, in Latin letters only. `
    + `Never copy ${src.name} script into a **Romanization** field.`);
  if (romTrans) lines.push(`Romanize the ${tgt.name} translation using ${tgt.rom}: every line of it, in Latin letters only.`);

  if (ocrImages) {
    // Asking the model to "fix" OCR errors made it rewrite names (e.g. アルス → シルス) and add notes inside the
    // fields, so it may only fix a character when the right word is certain.
    lines.push("", `The text was read from ${ocrImages > 1 ? "images" : "an image"} by an OCR program and may contain a few misread characters.`,
      "Translate it as given. Correct a character only when the intended word is certain from the context; never change or guess names. "
      + "Do not mention the OCR and do not add notes inside the fields.");
    if (manga) lines.push(`It comes from manga ${ocrImages > 1 ? "pages" : "page"}, one line per speech bubble, already in reading order: keep that order.`);
  }

  if (n && manga) {
    lines.push("", `${n > 1 ? "These images are manga pages, so they are" : "This image is a manga page, so it is"} read from right to left.`, ...MANGA_RULES);
    if (n > 1) lines.push("4. Keep the images in the order they were shared (all of image 1 before image 2).");
    lines.push(`In the **Transcripted text** field start every line with its location tag, e.g. "1. [${n > 1 ? "image 1, " : ""}top panel, right bubble] ...", `
      + "and order the lines by these rules. Use the same numbering in every field.");
  }

  // Some models copied the bracketed placeholders literally (and then looped on them).
  lines.push("", "reply in the following format, replacing every [description in square brackets] with the real content "
    + "(never write the bracketed descriptions themselves):", "");
  fields.forEach(([key, placeholder]) => lines.push(`**${key}**: ${placeholder}`));

  if (translationOnly) {
    lines.push("", `Reply with ONLY ${fields.length > 1 ? "the fields" : "the field"} above. Do not add romanization, explanations, notes, comments or any other text.`);
  } else {
    lines.push("", `**${NOTES_LABEL}:**`);
    lines.push(...notesInstructions({ src, tgt, romOrig, romTrans, advanced }));
  }

  if (text) lines.push("", "Text:", '"""', text, '"""');
  return lines.join("\n");
}

function notesInstructions({ src, tgt, romOrig, romTrans, advanced }) {
  const lines = [];
  if (advanced) {
    lines.push("[in-depth analysis, see below]", "", `In the "${NOTES_LABEL}" section give an in-depth analysis:`);
    lines.push("- break the text down section by section (phrase by phrase); for each section quote it in the original language"
      + (romOrig ? " with its romanization" : "") + ", then give the matching part of the translation"
      + (romTrans ? " with its romanization" : "") + ", and its literal meaning;");
    lines.push("- explain each section in detail: grammar, particles and conjugations, word choice, nuance and register;");
    for (const l of [src, tgt]) {
      if (l.latin) continue;
      lines.push(`- after the breakdown, add a sub-section titled "**${l.charsLabel || "Script notes"}**" for the ${l.name} text with `
        + `${l.chars || "notes on the script (letters, spelling and pronunciation) where helpful"}. Do not skip this sub-section.`);
    }
  } else {
    lines.push("[extra explanations and notes]");
  }
  return lines;
}

// Prompt as shown in the "Prompt sent" panel (images are not text, so just note how many).
export const promptWithImageNote = (prompt, n) => prompt + (n ? `\n\n[+ ${plural(n, "image")}]` : "");

// Reasoning a model wrote inline as <think>…</think> (models without Ollama's separate thinking field).
export function extractThinking(s) {
  return [...s.matchAll(/<think>([\s\S]*?)(?:<\/think>|$)/g)].map((m) => m[1].trim()).filter(Boolean).join("\n\n");
}

// Removes <think> blocks and normalizes the notes heading: bold, with an empty line before it.
export function cleanOutput(s) {
  return s
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, "")
    .replace(/^[ \t#>*_]*extra explanations(?:[ \t]+and[ \t]+notes)?(?=[ \t*_]*(?::|$))[ \t*_]*:?[ \t*_]*(.*)$/gim,
      (_, rest) => `\n**${NOTES_LABEL}:**` + (rest.trim() ? `\n${rest.trim()}` : ""))
    // "**Translation**: [text]": the placeholder's brackets kept around the real content, on one or more lines
    // (up to the next bold field). Values containing other brackets (e.g. "[top panel]" tags) are left alone.
    .replace(/^([ \t]*\*\*[^*\n]+\*\*[ \t]*:?[ \t]*)\[([^[\]]+)\][ \t]*(?=\n[ \t]*\*\*|\n*$)/gm, "$1$2")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
