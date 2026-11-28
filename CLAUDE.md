# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

Quick AI Translator: a minimal browser app that translates text or images using local LLM servers (Ollama, LM Studio or any OpenAI-compatible server, configured in `config.json`). See `README.md` for features and usage.

## Hard constraints

- **No dependencies, no build step, no frameworks, no Python.** Plain HTML + CSS + vanilla JS (ES modules). Don't add npm, bundlers, CSS frameworks or CDNs unless the user explicitly asks.
- **One approved exception: pdf.js** (user request), vendored in `vendor/pdfjs/` (6.5.438 from npm `pdfjs-dist`; only `pdf.min.mjs`, `pdf.worker.min.mjs`, `cmaps/`, `standard_fonts/`, `iccs/`, `wasm/` without QuickJS; see `VERSION.txt`). Never load it from a CDN. To update, replace those files from the new package.
- **Colors:** never use purple or fuchsia/magenta in the UI. The accent is teal (`--accent` in `css/base.css`); keep light and dark variants in sync.
- Keep the UI minimal and modern; reuse the existing tokens and component classes (`.card`, `.primary`, `.secondary`, `.icon-btn`, `.link-btn`, `.switch`).

## Running

- `start.cmd` → `serve.ps1` serves the folder on `http://localhost:8765` (HttpListener, built into Windows) and opens the browser.
- The app must be served from `localhost`: ES modules don't load from `file://`, and Ollama's CORS rejects `Origin: null`.
- `serve.ps1` only serves the extensions in `$types` (app: `.html .css .js .json`; pdf.js: `.mjs .wasm .bcmap .pfb .ttf .icc`) inside the app folder, with a path-traversal check. Add a MIME type there if a new file type is needed.
- `config.json` lists the servers as `{ "<name>": "<url>" }` (user-defined format; keep it flat). A name containing "Ollama" → Ollama API; any other name → OpenAI-compatible API. Missing/invalid file → defaults Ollama `:11434` + LmStudio `:1234`.
- Ollama API: `GET /api/tags` (models; `capabilities` contains `vision` / `thinking`), `POST /api/chat` (NDJSON stream, images as base64 without the `data:` prefix, reasoning in `message.thinking`, `done_reason`).
- OpenAI-compatible API: LM Studio's `GET /api/v0/models` (`type`: llm / vlm / embeddings) falling back to `GET /v1/models` (vision unknown → `vision: null`, images allowed); `POST /v1/chat/completions` SSE (images as `image_url` data URLs, reasoning in `delta.reasoning_content`, `finish_reason`). LM Studio needs **Enable CORS** turned on.
- Thinking: `think: false` is sent to Ollama models with the `thinking` capability. Hybrid models (qwen3) obey; "thinking-only" models (e.g. Qwen3-VL Thinking, renderer `qwen3-vl-thinking`) ignore it and reason for minutes, so their reasoning is streamed into the Thinking panel and they get `num_ctx: 8192` (the 4096 default filled up before the answer; 16k didn't fit in the user's 8 GB VRAM and ran ~3x slower).

## Architecture

- `index.html`: markup only. A tiny inline script only shows a notice when opened via `file://`.
- `js/app.js`: entry point. Wires modules together and owns the translate / open entry / new flows.
- `js/state.js`: `els` (DOM references by id) and `state` (backends, backend, models, images, controller, rawOutput, rawThinking, errorMsg, history, activeId…). Modules share state through it.
- `js/backends/`: `index.js` reads `config.json` and creates one backend per server; `ollama.js` / `openai.js` implement the same interface `{ name, url, kind, fetchModels(), streamChat({ model, prompt, images }, { signal, onText, onThinking }) → { finishReason }, unreachableHint }`; `stream.js` has the shared line reader.
- `js/editor.js`: input card (server/model pickers, images, switches, `validate()`, `showWarn()`). `js/output.js`: result rendering + Thinking panel. `js/history-panel.js`: sidebar.
- `js/pdf/`: `reader.js` (pdf.js: `openPdf`/`closePdf`, `readPage` → text, embedded images, scanned-page render; Kangxi radicals normalized), `book.js` (`translateBook`: page by page, `numCtx` 8192, previous page as context, repeated images kept once, 3 consecutive failures abort), `prompts.js` (book-mode prompts, `NO_TEXT`), `panel.js` (PDF panel, range/output; reports changes through `onChange`, no editor import), `print.js` (book HTML from `css/book.css`, print-to-PDF via hidden iframe, HTML download, plain text).
- Translated PDF = browser print dialog ("Save as PDF"): no PDF-writing library (would need another dependency plus large CJK fonts). Layout: title page, one page per source page (translation + images as they are), "Image notes" page right after pages whose images contain text.
- `js/prompt.js`: `buildPrompt()` and `cleanOutput()`; `js/config.js`: `LANGS` table (latin flag, romanization system, character-notes text, short code).
- Avoid import cycles: `history-panel` calls back into `app` through the `onOpen` handler passed to `initHistoryPanel`.
- CSS is split by area: `base` (tokens + controls), `layout`, `history`, `translator`; `export.css` is inlined into exported files by `js/export.js`.

## Prompt rules (from the user; keep them)

- Format: `**Transcripted text**`, then `**Romanization**` / `**Translation**`, then a bold `**Extra explanations and notes:**` line preceded by an empty line (`cleanOutput()` also enforces this on the reply).
- Romanization appears only when a language isn't Latin-script: source non-Latin → romanize the original (before Translation); target non-Latin → romanize the translation (after Translation); both → both, labelled (original) / (translation).
- The prompt says "image"/"images" when images are attached, "text" otherwise.
- **Translation only**: the reply keeps only the fields (transcription, romanization, translation) and the prompt tells the model to add nothing else; no notes section. Advanced explanation is disabled while it's on. Remembered across sessions.
- **Advanced explanation**: section-by-section breakdown plus a required character-notes sub-section (Kanji/Hanzi/Hanja notes…) for non-Latin languages. Remembered across sessions.
- **Extra prompt** (collapsible textarea): appended to the end of every prompt as `Additional instructions:\n<text>` by `appendExtraPrompt()` (also each PDF page/image request). Remembered across sessions; saved per entry and shown (not re-saved as the preference) when an entry is opened.
- **PDF / book mode**: translation only, no romanization or notes; one page per request; rejoin layout-broken lines; skip headers/footers/page numbers; image notes use the `**Text in the image**` / `**Translation**` format; `NO_TEXT` when there's nothing to read. The three switches are disabled while a PDF is loaded.
- **Manga-Translation**: always off at startup regardless of language; when off the prompt has no reading-order text. When on (and images are attached) it adds the manga-page explanation and panel/bubble reading rules.

## Data

- History: IndexedDB `quick-ai-translator` / store `history`, entries `{ id, ts, server, model, src, tgt, translationOnly, advanced, manga, extraPrompt, text, images: [b64 jpeg], prompt, output, stopped, thinking, thinkingSeconds, durationSeconds }` (durationSeconds = response time shown next to "Result"). Opening an entry from another server switches to it. Older entries have no `server`. Translated PDFs are entries with `kind: "pdf"`, `pdfName`, `pageCount`, `range`, `pages: [{ n, translation, images: [{ b64, notes }], note }]` (and `text: ""`, `images: []`, `output: ""`); the original PDF is not stored. Old entries may have `ltr: false` instead of `manga: true` (handled by `isManga()`).
- Preferences: localStorage keys `server`, `model:<server name>` (legacy `model` is read for Ollama), `src`, `tgt`, `translationOnly`, `advanced`, `extraPrompt`.
- `docs/screenshot.png` (README image) is a 2× capture at 1280×820, light mode, taken with headless Edge driven over the DevTools protocol, so it shows a real result with history entries.

## Testing

There are no automated tests. Verify changes in a browser against a running Ollama: serve the folder on another localhost port (e.g. a copy of `serve.ps1` with `$port = 8766` and no `Start-Process`) and check the console, a text translation, an image translation, history (open, Ctrl/Shift select, delete) and export. Test data written on a test port stays in that origin's storage, separate from the user's history on port 8765.

- The browser tool's scripts time out after ~45 s: poll long (thinking-model) runs in several short calls.
- Without LM Studio running, test the OpenAI-compatible path with a small PowerShell HttpListener stand-in on `:1234` (CORS headers, `/api/v0/models`, SSE `/v1/chat/completions` with `reasoning_content` then `content`). Save such scripts with a UTF-8 BOM if they contain non-ASCII text, or Windows PowerShell 5 garbles it.
- Ollama may not be running; `ollama serve` in the background starts it (stop it afterwards).
- PDF tests: make fixture PDFs by printing an HTML page with headless Edge over the DevTools protocol (`Page.printToPDF`), e.g. text pages, a page with an embedded image containing text, and a "scanned" page (text drawn on a canvas image, so no text layer). Serve the fixture from the test server copy (extra route) and load it with a `DataTransfer` drop. Stub the iframe's `print()` when testing "Translated PDF" so no print dialog opens.
