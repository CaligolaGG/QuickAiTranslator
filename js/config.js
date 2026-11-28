// Static configuration: Ollama address, defaults and the supported languages.

export const OLLAMA_URL = "http://localhost:11434";
export const MAX_IMAGE_SIDE = 2000; // larger images are downscaled before being sent
export const DEFAULT_SRC = "Japanese";
export const DEFAULT_TGT = "English";

// code:       short label used in the history list.
// latin:      written with the Latin alphabet (no romanization needed).
// rom:        romanization system the model should use.
// charsLabel: title of the writing-system notes in advanced mode.
// chars:      what those notes should contain.
export const LANGS = [
  { name: "Japanese", code: "JA", latin: false, rom: "Hepburn rōmaji", charsLabel: "Kanji notes",
    chars: "notes on each kanji used: its meaning, its on'yomi and kun'yomi readings, the reading used here, and how it contributes to the word" },
  { name: "English", code: "EN", latin: true },
  { name: "Chinese (Simplified)", code: "ZH", latin: false, rom: "pinyin with tone marks", charsLabel: "Hanzi notes",
    chars: "notes on each hanzi used: its meaning, its pinyin, and its radical/components when useful" },
  { name: "Chinese (Traditional)", code: "ZH-T", latin: false, rom: "pinyin with tone marks", charsLabel: "Hanzi notes",
    chars: "notes on each hanzi used: its meaning, its pinyin, and its radical/components when useful" },
  { name: "Korean", code: "KO", latin: false, rom: "Revised Romanization", charsLabel: "Hanja notes",
    chars: "notes on the key words: for Sino-Korean words give the underlying hanja and their meaning, if possible" },
  { name: "Italian", code: "IT", latin: true },
  { name: "Spanish", code: "ES", latin: true },
  { name: "French", code: "FR", latin: true },
  { name: "German", code: "DE", latin: true },
  { name: "Portuguese", code: "PT", latin: true },
  { name: "Dutch", code: "NL", latin: true },
  { name: "Polish", code: "PL", latin: true },
  { name: "Turkish", code: "TR", latin: true },
  { name: "Vietnamese", code: "VI", latin: true },
  { name: "Indonesian", code: "ID", latin: true },
  { name: "Russian", code: "RU", latin: false, rom: "scientific transliteration" },
  { name: "Ukrainian", code: "UK", latin: false, rom: "national transliteration" },
  { name: "Greek", code: "EL", latin: false, rom: "ISO 843 transliteration" },
  { name: "Arabic", code: "AR", latin: false, rom: "standard Arabic romanization" },
  { name: "Hebrew", code: "HE", latin: false, rom: "standard Hebrew romanization" },
  { name: "Hindi", code: "HI", latin: false, rom: "IAST" },
  { name: "Thai", code: "TH", latin: false, rom: "RTGS" },
];

export const findLang = (name) => LANGS.find((l) => l.name === name);
export const lang = (name) => findLang(name) || LANGS[0];
export const langCode = (name) => findLang(name)?.code || name;
