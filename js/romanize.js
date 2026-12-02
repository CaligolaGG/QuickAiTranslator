// Second pass for the Romanization field(s). Models (especially 7–8B ones) often paste the original script into
// the field, or romanize only the first line, when they have to transcribe, romanize and translate in one reply.
// When a Romanization field is still mostly non-Latin letters, one short request that only romanizes the text,
// line by line, replaces that field.

import { lang } from "./config.js";
import { cleanOutput } from "./prompt.js";

const MAX_NON_LATIN = 0.2; // share of non-Latin letters above which a Romanization field is redone

// Share of letters that aren't Latin (kana, kanji, hangul, Cyrillic…); 1 when there are no letters at all.
export function nonLatinShare(s) {
  const letters = s.match(/\p{L}/gu) || [];
  if (!letters.length) return 1;
  return letters.filter((c) => !/\p{Script=Latin}/u.test(c)).length / letters.length;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// "**Label**: value" up to the next bold field or heading (the notes heading included).
const fieldRe = (label) =>
  new RegExp(`(^|\\n)([ \\t]*\\*\\*${escapeRe(label)}\\*\\*[ \\t]*:?[ \\t]*)([\\s\\S]*?)(?=\\n[ \\t]*\\*\\*[^*\\n]+\\*\\*|$)`);

export function getField(output, label) {
  const m = output.match(fieldRe(label));
  return m ? m[3].trim() : null;
}

export function replaceField(output, label, value) {
  return output.replace(fieldRe(label), (_, before, head) => `${before}${head}${value}`);
}

// Romanization fields that need redoing: [{ label, field, text, lang }]. `sourceText` is the original text
// when the app knows it (typed text, OCR text); otherwise the reply's Transcripted text is used.
export function romanizationJobs(output, { srcName, tgtName, translationOnly, sourceText = "" }) {
  if (translationOnly) return [];
  const src = lang(srcName);
  const tgt = lang(tgtName);
  const both = !src.latin && !tgt.latin;
  const jobs = [];
  const check = (label, text, l) => {
    const field = getField(output, label);
    if (field === null || !text?.trim()) return; // field missing: nothing to replace
    if (nonLatinShare(field) > MAX_NON_LATIN) jobs.push({ label, field, text: text.trim(), lang: l });
  };
  if (!src.latin) check(both ? "Romanization (original)" : "Romanization", sourceText || getField(output, "Transcripted text"), src);
  if (!tgt.latin) check(both ? "Romanization (translation)" : "Romanization", getField(output, "Translation"), tgt);
  return jobs;
}

export function buildRomanizationPrompt({ text, lang: l }) {
  return [
    `Romanize the following ${l.name} text using ${l.rom}.`,
    "Go line by line: write one line of romanization for each line of the text, in the same order.",
    `Use only Latin letters (with the marks ${l.rom} uses); romanize names by their sound, using the readings that fit the context.`,
    `Reply with ONLY the romanization: no ${l.name} script, no translation, no labels, no comments.`,
    "",
    '"""', text, '"""',
  ].join("\n");
}

// Cleans the dedicated reply; keeps the old field if the new one isn't better.
export function pickRomanization(reply, oldField) {
  const text = cleanOutput(reply)
    .replace(/^[ \t]*\*\*[^*\n]*romani[sz]ation[^*\n]*\*\*[ \t]*:?[ \t]*/i, "")
    .replace(/^"""\s*|\s*"""$/g, "")
    .trim();
  return text && nonLatinShare(text) < nonLatinShare(oldField) ? text : oldField;
}
