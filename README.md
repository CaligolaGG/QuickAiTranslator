# Quick AI Translator

A small, minimal web app for translating **text or images** with the AI models you run locally in [Ollama](https://ollama.com).

No installs, no build step, no dependencies: just HTML, CSS and plain JavaScript, served by a tiny PowerShell script that ships with Windows.

![Quick AI Translator: history sidebar, model and language pickers, and a Japanese → English translation with romanization and notes](docs/screenshot.png)

## Features

- **Model picker** with every model you've downloaded in Ollama (models that can read images are marked `· vision`).
- **Language pair** selector (default Japanese → English) with a ⇄ button to swap them.
- **Text or images**: type/paste text, or drag & drop, paste (Ctrl+V) or pick one or more images.
- **Structured reply**: transcribed text, translation, and the **romanization** when a language doesn't use the Latin alphabet (of the original text, of the translation, or both), followed by **Extra explanations and notes**.
- **Translation only** switch: reply with just the transcription, romanization and translation, no explanations.
- **Advanced explanation** switch: section-by-section breakdown of the text (grammar, nuance…) plus notes on the characters used (e.g. kanji meanings and readings).
- **Manga-Translation** switch: tells the model the images are manga pages and how to read panels and speech bubbles (right to left).
- **History** sidebar with every translation (images, text and answer), saved in the browser. Click to reopen, select with checkboxes / Ctrl+click / Shift+click, delete one, many or all.
- **Export** any history entry as a self-contained HTML file (images included; printable to PDF).
- Streams the answer as it's generated, with Stop, Copy and a "Prompt sent" view. Light and dark mode follow the system.

## Requirements

- Windows (for the `start.cmd` launcher; see below for other systems)
- [Ollama](https://ollama.com) running locally on the default port `11434`
- At least one model, and a **vision** model to translate images, e.g.:

```powershell
ollama pull qwen2.5vl:7b
```

## Usage

Double-click **`start.cmd`**. It serves the app on `http://localhost:8765` and opens it in your browser. Close the minimized PowerShell window to stop it.

> Opening `index.html` directly doesn't work: browsers don't run the app's JavaScript modules from `file://`, and Ollama only accepts requests from `localhost` pages.

On macOS/Linux, serve the folder with any static server on localhost, for example `python3 -m http.server 8765`, then open `http://localhost:8765`.

Shortcuts: **Ctrl+Enter** translates, **Esc** closes the image viewer.

## How it works

The page talks directly to Ollama's HTTP API: `GET /api/tags` lists the models and `POST /api/chat` streams the reply (images are sent as base64 JPEG). The prompt is built from the selected languages and switches (open **Prompt sent** under the result to see it).

History lives in the browser's IndexedDB and preferences (languages, model, Translation only, Advanced explanation) in localStorage, both tied to `http://localhost:8765`. Clearing site data for that address erases the history.

## Project structure

```
index.html            markup
start.cmd, serve.ps1  launcher + static server (localhost only, serves .html/.css/.js)
css/                  base, layout, history, translator, export styles
docs/                 README screenshot
js/
  app.js              entry point: translate, open entry, shortcuts
  editor.js           model/language pickers, images, switches, warnings
  output.js           result rendering, copy
  history-panel.js    history list, selection, delete, export button
  prompt.js           prompt building and reply clean-up
  ollama.js           Ollama API client
  storage.js          localStorage prefs + IndexedDB history
  export.js           HTML export
  markdown.js         minimal Markdown renderer
  config.js           Ollama URL, defaults, languages
  state.js            shared DOM references and app state
  entry.js, images.js, utils.js   helpers
```

## Notes

Translation quality depends on the model. Small (7–8B) models can get romanization, character notes or manga reading order wrong; larger models do noticeably better.
