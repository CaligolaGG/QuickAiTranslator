// Shared DOM references and mutable app state.

const $ = (id) => document.getElementById(id);

export const els = {
  // status & editor
  statusDot: $("statusDot"), statusText: $("statusText"),
  model: $("model"), refresh: $("refresh"), src: $("src"), tgt: $("tgt"), swap: $("swap"),
  text: $("text"), drop: $("drop"), thumbs: $("thumbs"), pick: $("pick"), file: $("file"), warn: $("warn"),
  go: $("go"), stop: $("stop"), clear: $("clear"), manga: $("manga"), tonly: $("tonly"), adv: $("adv"),
  viewer: $("viewer"),
  // result
  output: $("output"), promptView: $("promptView"), copy: $("copy"), export: $("export"),
  // history
  history: $("history"), selAll: $("selAll"), delSel: $("delSel"),
};

export const state = {
  models: [],        // [{ name, vision, thinking }]
  images: [],        // [{ url, b64 }] attached to the current request
  controller: null,  // AbortController of the running translation (null when idle)
  rawOutput: "",     // model output as received
  errorMsg: "",      // last error, shown until the next attempt
  history: [],       // saved entries, newest first
  activeId: null,    // id of the history entry shown in the result
};
