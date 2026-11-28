# Quick AI Translator

A small, minimal web app for translating **text or images** with the AI models you run locally in [Ollama](https://ollama.com) or [LM Studio](https://lmstudio.ai) (or any OpenAI-compatible server).

No installs, no build step, no dependencies: just HTML, CSS and plain JavaScript, served by a tiny PowerShell script that ships with Windows.

![Quick AI Translator: history sidebar, model and language pickers, and a Japanese → English translation with romanization and notes](docs/screenshot.png)

## Features

- **Server picker** (Ollama, LM Studio, or any server you add to `config.json`) and **model picker** with the models available there (models that can read images are marked `· vision`).
- **Language pair** selector (default Japanese → English) with a ⇄ button to swap them.
- **Text or images**: type/paste text, or drag & drop, paste (Ctrl+V) or pick one or more images.
- **Structured reply**: transcribed text, translation, and the **romanization** when a language doesn't use the Latin alphabet (of the original text, of the translation, or both), followed by **Extra explanations and notes**.
- **Translation only** switch: reply with just the transcription, romanization and translation, no explanations.
- **Advanced explanation** switch: section-by-section breakdown of the text (grammar, nuance…) plus notes on the characters used (e.g. kanji meanings and readings).
- **Manga-Translation** switch: tells the model the images are manga pages and how to read panels and speech bubbles (right to left).
- **History** sidebar with every translation (images, text and answer), saved in the browser. Click to reopen, select with checkboxes / Ctrl+click / Shift+click, delete one, many or all.
- **Export** any history entry as a self-contained HTML file (images included; printable to PDF).
- Streams the answer as it's generated, with Stop, Copy and a "Prompt sent" view. Light and dark mode follow the system.
- **Thinking models**: their reasoning streams live into a collapsible "Thinking…" panel (saved with the entry). Models that can skip reasoning (e.g. `qwen3`) are asked to.

## Requirements

- Windows (for the `start.cmd` launcher; see below for other systems)
- At least one local LLM server:
  - [Ollama](https://ollama.com) (default `http://localhost:11434`), or
  - [LM Studio](https://lmstudio.ai) with its server started (Developer tab, default `http://localhost:1234`) and **Enable CORS** turned on in the server settings
- At least one model, and a **vision** model to translate images, e.g.:

```powershell
ollama pull qwen2.5vl:7b
```

## Configuring servers

The servers shown in the **Server** picker come from `config.json`: one entry per server, `"name": "url"`.

```json
{
  "Ollama": "http://localhost:11434",
  "LmStudio": "http://localhost:1234"
}
```

- A name containing **Ollama** uses Ollama's API; any other name uses the **OpenAI-compatible** API (`/v1/models`, `/v1/chat/completions`), which LM Studio, llama.cpp's server, vLLM and others provide.
- Change a URL to point at another machine, or add more entries (e.g. `"Ollama (desktop)": "http://192.168.1.20:11434"`). The other server must accept requests from `http://localhost:8765` (CORS; for Ollama, set `OLLAMA_ORIGINS` on that machine).
- Reload the page after editing. If the file is missing or invalid the app falls back to the two defaults above.

## Usage

Double-click **`start.cmd`**. It serves the app on `http://localhost:8765` and opens it in your browser. Close the minimized PowerShell window to stop it.

> Opening `index.html` directly doesn't work: browsers don't run the app's JavaScript modules from `file://`, and the LLM servers only accept requests from web pages they allow (Ollama allows `localhost` pages by default).

On macOS/Linux, serve the folder with any static server on localhost, for example `python3 -m http.server 8765`, then open `http://localhost:8765`.

Shortcuts: **Ctrl+Enter** translates, **Esc** closes the image viewer.

## How it works

The page talks directly to the selected server:

- **Ollama**: `GET /api/tags` lists the models, `POST /api/chat` streams the reply (images as base64 JPEG). Thinking models get an 8k-token context so their reasoning doesn't crowd out the answer.
- **LM Studio / OpenAI-compatible**: `GET /api/v0/models` (LM Studio, tells vision models apart) or `GET /v1/models`, then `POST /v1/chat/completions` streams the reply (images as `image_url` data URLs).

The prompt is built from the selected languages and switches (open **Prompt sent** under the result to see it).

History lives in the browser's IndexedDB and preferences (server, model per server, languages, Translation only, Advanced explanation) in localStorage, both tied to `http://localhost:8765`. Clearing site data for that address erases the history.

## Project structure

```
index.html            markup
config.json           LLM servers shown in the Server picker
start.cmd, serve.ps1  launcher + static server (localhost only, serves .html/.css/.js/.json)
css/                  base, layout, history, translator, export styles
docs/                 README screenshot
js/
  app.js              entry point: translate, open entry, shortcuts
  editor.js           server/model/language pickers, images, switches, warnings
  output.js           result rendering, thinking panel, copy
  history-panel.js    history list, selection, delete, export button
  prompt.js           prompt building and reply clean-up
  backends/           index.js (reads config.json), ollama.js, openai.js, stream.js
  storage.js          localStorage prefs + IndexedDB history
  export.js           HTML export
  markdown.js         minimal Markdown renderer
  config.js           defaults, languages
  state.js            shared DOM references and app state
  entry.js, images.js, utils.js   helpers
```

## Notes

Translation quality depends on the model. Small (7–8B) models can get romanization, character notes or manga reading order wrong; larger models do noticeably better.

"Thinking" models are slow for translation: a Qwen3-VL *Thinking* model can reason for over a minute even for one sentence, and can't be told to skip it. For quick translations prefer an *Instruct* (non-thinking) model, or a hybrid one like `qwen3` that the app asks to skip reasoning.
