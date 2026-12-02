// Shared DOM references and mutable app state.

const $ = (id) => document.getElementById(id);

export const els = {
  // status & editor
  statusDot: $("statusDot"), statusText: $("statusText"),
  server: $("server"), model: $("model"), refresh: $("refresh"),
  settingsBtn: $("settingsBtn"), settingsPanel: $("settingsPanel"), unloadBtn: $("unloadBtn"), src: $("src"), tgt: $("tgt"), swap: $("swap"),
  text: $("text"), drop: $("drop"), thumbs: $("thumbs"), pick: $("pick"), file: $("file"), warn: $("warn"),
  go: $("go"), stop: $("stop"), clear: $("clear"), manga: $("manga"), tonly: $("tonly"), adv: $("adv"),
  viewer: $("viewer"), extractFirst: $("extractFirst"),
  ocrRow: $("ocrRow"), ocrServer: $("ocrServer"), ocrModel: $("ocrModel"), ocrLoad: $("ocrLoad"),
  ocrExtraBox: $("ocrExtraBox"), ocrExtra: $("ocrExtra"), ocrExtraBadge: $("ocrExtraBadge"), extraBox: $("extraBox"), extra: $("extra"), extraBadge: $("extraBadge"),
  // PDF panel
  pdfPanel: $("pdfPanel"), pdfName: $("pdfName"), pdfInfo: $("pdfInfo"), pdfRemove: $("pdfRemove"),
  pdfFrom: $("pdfFrom"), pdfTo: $("pdfTo"), savePdf: $("savePdf"), pdfStyle: $("pdfStyle"), bookStyle: $("bookStyle"),
  // result
  output: $("output"), promptView: $("promptView"), copy: $("copy"), export: $("export"),
  outTime: $("outTime"), ocrBox: $("ocrBox"), ocrLabel: $("ocrLabel"), ocrText: $("ocrText"), thinkBox: $("thinkBox"), thinkLabel: $("thinkLabel"), thinkText: $("thinkText"),
  // history
  history: $("history"), selAll: $("selAll"), delSel: $("delSel"),
};

export const state = {
  backends: [],      // LLM servers from config.json (see js/backends)
  backend: null,     // the selected server
  configError: "",   // shown when config.json couldn't be read
  models: [],        // [{ name, vision (true/false/null = unknown), thinking }]
  ocrBackend: null,  // server of the OCR model (Extract Text First)
  ocrModels: [],     // models of that server
  images: [],        // [{ url, b64 }] attached to the current request
  pdf: null,         // loaded PDF { doc, name, pageCount } (replaces text/images while set)
  book: null,        // translated PDF shown in the result (see js/pdf/book.js)
  controller: null,  // AbortController of the running translation (null when idle)
  rawOutput: "",     // model output as received
  rawThinking: "",   // model reasoning as received (thinking models)
  rawOcr: "",        // text read by the OCR model (Extract Text First)
  ocrModelName: "",  // the OCR model that read it
  thinkingStart: 0,  // when the first reasoning chunk arrived (ms)
  thinkingSeconds: 0, // how long the model reasoned before answering
  requestStart: 0,   // when the running request started (ms; 0 when idle)
  durationSeconds: 0, // total response time of the shown result
  errorMsg: "",      // last error, shown until the next attempt
  history: [],       // saved entries, newest first
  activeId: null,    // id of the history entry shown in the result
};
