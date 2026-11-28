# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

Quick AI Translator: a minimal browser app that translates text or images using local Ollama models. See `README.md` for features and usage.

## Hard constraints

- **No dependencies, no build step, no frameworks, no Python.** Plain HTML + CSS + vanilla JS (ES modules). Don't add npm, bundlers, CSS frameworks or CDNs unless the user explicitly asks.
- **Colors:** never use purple or fuchsia/magenta in the UI. The accent is teal (`--accent` in `css/base.css`); keep light and dark variants in sync.
- Keep the UI minimal and modern; reuse the existing tokens and component classes (`.card`, `.primary`, `.secondary`, `.icon-btn`, `.link-btn`, `.switch`).

## Running

- `start.cmd` → `serve.ps1` serves the folder on `http://localhost:8765` (HttpListener, built into Windows) and opens the browser.
- The app must be served from `localhost`: ES modules don't load from `file://`, and Ollama's CORS rejects `Origin: null`.
- `serve.ps1` only serves `.html`, `.css`, `.js` inside the app folder (with a path-traversal check). Add a MIME type to `$types` if a new file type is needed.
- Ollama API: `GET /api/tags` (models; `capabilities` contains `vision` / `thinking`), `POST /api/chat` (NDJSON stream, images as base64 without the `data:` prefix).

## Architecture

- `index.html`: markup only. A tiny inline script only shows a notice when opened via `file://`.
- `js/app.js`: entry point. Wires modules together and owns the translate / open entry / new flows.
- `js/state.js`: `els` (DOM references by id) and `state` (models, images, controller, rawOutput, errorMsg, history, activeId). Modules share state through it.
- `js/editor.js`: input card (pickers, images, switches, `validate()`, `showWarn()`). `js/output.js`: result rendering. `js/history-panel.js`: sidebar.
- `js/prompt.js`: `buildPrompt()` and `cleanOutput()`; `js/config.js`: `LANGS` table (latin flag, romanization system, character-notes text, short code).
- Avoid import cycles: `history-panel` calls back into `app` through the `onOpen` handler passed to `initHistoryPanel`.
- CSS is split by area: `base` (tokens + controls), `layout`, `history`, `translator`; `export.css` is inlined into exported files by `js/export.js`.

## Prompt rules (from the user; keep them)

- Format: `**Transcripted text**`, then `**Romanization**` / `**Translation**`, then a bold `**Extra explanations and notes:**` line preceded by an empty line (`cleanOutput()` also enforces this on the reply).
- Romanization appears only when a language isn't Latin-script: source non-Latin → romanize the original (before Translation); target non-Latin → romanize the translation (after Translation); both → both, labelled (original) / (translation).
- The prompt says "image"/"images" when images are attached, "text" otherwise.
- **Translation only**: the reply keeps only the fields (transcription, romanization, translation) and the prompt tells the model to add nothing else; no notes section. Advanced explanation is disabled while it's on. Remembered across sessions.
- **Advanced explanation**: section-by-section breakdown plus a required character-notes sub-section (Kanji/Hanzi/Hanja notes…) for non-Latin languages. Remembered across sessions.
- **Manga-Translation**: always off at startup regardless of language; when off the prompt has no reading-order text. When on (and images are attached) it adds the manga-page explanation and panel/bubble reading rules.

## Data

- History: IndexedDB `quick-ai-translator` / store `history`, entries `{ id, ts, model, src, tgt, translationOnly, advanced, manga, text, images: [b64 jpeg], prompt, output, stopped }`. Old entries may have `ltr: false` instead of `manga: true` (handled by `isManga()`).
- Preferences: localStorage keys `src`, `tgt`, `model`, `translationOnly`, `advanced`.
- `docs/screenshot.png` (README image) is a 2× capture at 1280×820, light mode, taken with headless Edge driven over the DevTools protocol, so it shows a real result with history entries.

## Testing

There are no automated tests. Verify changes in a browser against a running Ollama: serve the folder on another localhost port (e.g. a copy of `serve.ps1` with `$port = 8766` and no `Start-Process`) and check the console, a text translation, an image translation, history (open, Ctrl/Shift select, delete) and export. Test data written on a test port stays in that origin's storage, separate from the user's history on port 8765.
