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
- LM Studio (detected when `GET /api/v1/models` answers; `backend.native`): native REST API. `GET /api/v1/models` → `models[]` with `key`, `type`, `capabilities.vision`, `capabilities.reasoning.allowed_options`, `loaded_instances[].config`, `max_context_length`. `POST /api/v1/models/load` accepts ONLY `model, context_length, eval_batch_size, physical_batch_size, parallel, flash_attention, num_experts, offload_kv_cache_to_gpu, speculative_*, echo_load_config` (strict schema: anything else → `unrecognized_keys`; GPU offload, MoE-on-CPU, threads, KV quantization, mmap are GUI-only). `POST /api/v1/models/unload {instance_id}`. `POST /api/v1/chat` SSE (`event:` + `data:` lines; `message.delta`, `reasoning.delta`, `error`, `chat.end`), `input` = string or `[{type:"text",content},{type:"image",data_url}]`, `reasoning: "off"`, `store: false`. CORS is allowed by LM Studio when "Enable CORS" is on (it is on the user's machine).
- Other OpenAI-compatible servers / old LM Studio: `GET /api/v0/models` → `GET /v1/models` (vision unknown → `vision: null`); `POST /v1/chat/completions` SSE (images as `image_url`, `delta.reasoning_content`, `finish_reason`).
- Thinking (tested on the user's machine): LM Studio + Qwen3.5 35B A3B ignores `enable_thinking: false` and `chat_template_kwargs` (reasons 70 s+, no answer) and `/no_think`; native `reasoning: "off"` → answer in ~1 s. Gemma 4 obeys `enable_thinking`. `reasoning_effort: "none"` must NOT be sent (Gemma 4 then writes its reasoning into the answer). Ollama: `think: false` for models with the `thinking` capability; hybrid models (qwen3) obey, "thinking-only" ones (Qwen3-VL Thinking) don't, so they get `num_ctx` ≥ 8192 and their reasoning streams into the Thinking panel (16k didn't fit in 8 GB VRAM and ran ~3x slower).
- Model settings (`js/model-settings.js`, ⚙ button): per server in localStorage `modelSettings:<server>`; defaults for 8 GB VRAM + 64 GB RAM (i7-11700KF, 8 cores). Ollama → `options` (`num_ctx` max'd with PDF/thinking minimums, `num_gpu`, `num_thread`, `num_batch`, `temperature`) + `keep_alive`. LM Studio → `backend.prepare()` before each translation / PDF: reloads the model via the load API when a loaded instance's config differs from the settings ("Load models with these settings").

## Architecture

- `index.html`: markup only. A tiny inline script only shows a notice when opened via `file://`.
- `js/app.js`: entry point. Wires modules together and owns the translate / open entry / new flows.
- `js/state.js`: `els` (DOM references by id) and `state` (backends, backend, models, images, controller, rawOutput, rawThinking, errorMsg, history, activeId…). Modules share state through it.
- `js/backends/`: `index.js` reads `config.json` and creates one backend per server; `ollama.js` / `openai.js` implement the same interface `{ name, url, kind, fetchModels(), streamChat({ model, prompt, images, numCtx, settings }, { signal, onText, onThinking }) → { finishReason }, unreachableHint }`, plus optional `prepare(model, settings, { signal, onStatus })` (LM Studio load) and `unloadAll()` → unloaded names (Ollama: `/api/ps` then `keep_alive: 0` via `/api/generate`, `/api/embed` for embedding models; LM Studio: unload every `loaded_instances` id; generic OpenAI servers: nothing). The ⏏ button (`editor.js`) calls it on every configured server, is disabled while translating, and reports in the status line; `stream.js` has the shared line reader.
- `js/editor.js`: input card (server/model pickers, images, switches, `validate()`, `showWarn()`). `js/output.js`: result rendering + Thinking panel. `js/history-panel.js`: sidebar.
- `js/pdf/`: `reader.js` (pdf.js: `openPdf`/`closePdf`, `readPage` → text, embedded images, scanned-page render; Kangxi radicals normalized), `book.js` (`translateBook`: page by page, `numCtx` 8192, previous page as context, repeated images kept once, 3 consecutive failures abort), `prompts.js` (book-mode prompts, `NO_TEXT`), `panel.js` (PDF panel, range/output; reports changes through `onChange`, no editor import), `print.js` (book HTML from `css/book.css`, print-to-PDF via hidden iframe, HTML download, plain text).
- `js/pdf/style.js`: font & layout of the translated PDF (font preset or custom name — sanitized before going into CSS — size, weight, line spacing, alignment, indent, paragraph spacing, page size via `@page size`, margins, page numbers). Saved in localStorage `bookStyle`; `bookStyleCss()` is appended after `css/book.css` by `print.js`. Rendered into two containers (`#pdfStyle` in the PDF panel, `#bookStyle` in the result card when a book is shown) that keep each other in sync.
- Translated PDF = browser print dialog ("Save as PDF"): no PDF-writing library (would need another dependency plus large CJK fonts). Layout: title page, one page per source page (translation + images as they are), "Image notes" page right after pages whose images contain text.
- `js/prompt.js`: `buildPrompt()` and `cleanOutput()`; `js/config.js`: `LANGS` table (latin flag, romanization system, character-notes text, short code).
- Avoid import cycles: `history-panel` calls back into `app` through the `onOpen` handler passed to `initHistoryPanel`.
- CSS is split by area: `base` (tokens + controls), `layout`, `history`, `translator`; `export.css` is inlined into exported files by `js/export.js`.

## Prompt rules (from the user; keep them)

- Format: `**Transcripted text**`, then `**Romanization**` / `**Translation**`, then a bold `**Extra explanations and notes:**` line preceded by an empty line (`cleanOutput()` also enforces this on the reply).
- Romanization appears only when a language isn't Latin-script: source non-Latin → romanize the original (before Translation); target non-Latin → romanize the translation (after Translation); both → both, labelled (original) / (translation).
- The prompt says "image"/"images" when images are attached, "text" otherwise.
- **Translation only**: no notes section and never a Romanization field; for typed text (no images) only the `**Translation**` field (no transcription, it would repeat the input); with images `**Transcripted text**` + `**Translation**`. The prompt tells the model to add nothing else. Advanced explanation is disabled while it's on. Remembered across sessions.
- **Advanced explanation**: section-by-section breakdown plus a required character-notes sub-section (Kanji/Hanzi/Hanja notes…) for non-Latin languages. Remembered across sessions.
- **Extra prompt** (collapsible textarea): appended to the end of every prompt as `Additional instructions:\n<text>` by `appendExtraPrompt()` (also each PDF page/image request). Remembered across sessions; saved per entry and shown (not re-saved as the preference) when an entry is opened.
- **PDF / book mode**: translation only, no romanization or notes; one page per request; rejoin layout-broken lines; skip headers/footers/page numbers; image notes use the `**Text in the image**` / `**Translation**` format; `NO_TEXT` when there's nothing to read. The three switches are disabled while a PDF is loaded.
- **Manga-Translation**: always off at startup regardless of language; when off the prompt has no reading-order text. When on (and images are attached) it adds the manga-page explanation and panel/bubble reading rules.

## Data

- History: IndexedDB `quick-ai-translator` / store `history`, entries `{ id, ts, server, model, src, tgt, translationOnly, advanced, manga, extraPrompt, text, images: [b64 jpeg], prompt, output, stopped, thinking, thinkingSeconds, durationSeconds }` (durationSeconds = response time shown next to "Result"). Opening an entry from another server switches to it. Older entries have no `server`. Translated PDFs are entries with `kind: "pdf"`, `pdfName`, `pageCount`, `range`, `pages: [{ n, translation, images: [{ b64, notes }], note }]` (and `text: ""`, `images: []`, `output: ""`); the original PDF is not stored. Old entries may have `ltr: false` instead of `manga: true` (handled by `isManga()`).
- Preferences: localStorage keys `server`, `model:<server name>` (legacy `model` is read for Ollama), `modelSettings:<server name>` (JSON), `bookStyle` (JSON), `src`, `tgt`, `translationOnly`, `advanced`, `extraPrompt`.
- `docs/screenshot.png` (README image) is a 2× capture at 1280×820, light mode, taken with headless Edge driven over the DevTools protocol, so it shows a real result with history entries.

## Testing

There are no automated tests. Verify changes in a browser against a running Ollama: serve the folder on another localhost port (e.g. a copy of `serve.ps1` with `$port = 8766` and no `Start-Process`) and check the console, a text translation, an image translation, history (open, Ctrl/Shift select, delete) and export. Test data written on a test port stays in that origin's storage, separate from the user's history on port 8765.

- The browser tool's scripts time out after ~45 s: poll long (thinking-model) runs in several short calls.
- The user may have their own models loaded (e.g. `qwen3-vl-30b-a3b-instruct` in LM Studio): never unload those while testing. When testing "Unload all", stub the unload request for models you didn't load.
- LM Studio is installed (Qwen3.5 35B A3B MoE, Qwen3-VL 30B A3B Instruct, Gemma 4 E4B). Probe its APIs with curl/Node first; loading Qwen3.5 takes ~20 s and fills the 8 GB of VRAM, so unload models you loaded for testing afterwards (`/api/v1/models/unload`; Ollama: `keep_alive: 0`).
- Without LM Studio running, test the OpenAI-compatible path with a small PowerShell HttpListener stand-in on `:1234` (CORS headers, `/api/v0/models`, SSE `/v1/chat/completions` with `reasoning_content` then `content`). Save such scripts with a UTF-8 BOM if they contain non-ASCII text, or Windows PowerShell 5 garbles it.
- Ollama may not be running; `ollama serve` in the background starts it (stop it afterwards).
- PDF tests: make fixture PDFs by printing an HTML page with headless Edge over the DevTools protocol (`Page.printToPDF`), e.g. text pages, a page with an embedded image containing text, and a "scanned" page (text drawn on a canvas image, so no text layer). Serve the fixture from the test server copy (extra route) and load it with a `DataTransfer` drop. Stub the iframe's `print()` when testing "Translated PDF" so no print dialog opens.
