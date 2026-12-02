# Quick AI Translator

A small, minimal web app for translating **text or images** with the AI models you run locally in [Ollama](https://ollama.com) or [LM Studio](https://lmstudio.ai) (or any OpenAI-compatible server).

No installs and no build step: just HTML, CSS and plain JavaScript, served by a tiny PowerShell script that ships with Windows. The only third-party code is [pdf.js](https://mozilla.github.io/pdf.js/), stored locally in `vendor/` for reading PDFs.

![Quick AI Translator: history sidebar, model and language pickers, and a Japanese → English translation with romanization and notes](docs/screenshot.png)

## Features

- **Server picker** (Ollama, LM Studio, or any server you add to `config.json`) and **model picker** with the models available there, **smallest first**, each with its parameter count, size on disk and capability icons: 👁 vision, 🧠 thinking, 🔧 tools, 🧩 MoE, 🔊 audio.
- **Language pair** selector (default Japanese → English) with a ⇄ button to swap them.
- **Text or images**: type/paste text, or drag & drop, paste (Ctrl+V) or pick one or more images.
- **PDFs / books**: drop a PDF, pick all pages (default) or a range, and get the translation in the app or as a **translated PDF** (see below).
- **Romanization check**: if a model pastes the original script into the Romanization field instead of romanizing it (common with 7–8B models on long texts), the app asks the same model for a romanization-only pass, line by line, and puts that in the field.
- **Structured reply**: transcribed text, translation, and the **romanization** when a language doesn't use the Latin alphabet (of the original text, of the translation, or both), followed by **Extra explanations and notes**.
- **Translation only** switch: reply with just the translation, no romanization or explanations (for images, the transcribed text is kept too, so you can see what the model read).
- **Advanced explanation** switch: section-by-section breakdown of the text (grammar, nuance…) plus notes on the characters used (e.g. kanji meanings and readings).
- **Extra prompt**: your own instructions, added to the end of every prompt (text, images and PDF pages), e.g. a tone or a list of names. Remembered between sessions.
- **Extract Text First** switch: for images (and a PDF's scanned pages and pictures), a separate **OCR** model reads the text first, then the translation model translates it as plain text, two requests in a row (see below).
- **Manga-Translation** switch: tells the model the images are manga pages and how to read panels and speech bubbles (right to left).
- **History** sidebar with every translation (images, text and answer), saved in the browser. Click to reopen, select with checkboxes / Ctrl+click / Shift+click, delete one, many or all.
- **Export** any history entry as a self-contained HTML file (images included; printable to PDF).
- Streams the answer as it's generated, with Stop, Copy and a "Prompt sent" view. Light and dark mode follow the system.
- **Model settings** (⚙ next to the model): context length, GPU layers, CPU threads, batch sizes, flash attention, KV cache placement, keep-loaded time, temperature and a **Disable thinking** switch, saved per server, with defaults for an 8 GB GPU + 64 GB RAM running big MoE models (see below).
- **Switching models unloads the old ones**: when you press Translate with a different model than last time, every loaded model (all servers) is unloaded first, so models picked by accident can't pile up in memory and crash the system.
- **Unload all models** (⏏ next to ⚙): frees VRAM and RAM by unloading every loaded model on every configured server (Ollama and LM Studio). The status line says how many; hover it for the names.
- **Loop protection**: if a model gets stuck repeating the same block (or the same lines) over and over, the app stops it, removes the repeats and says so. Model settings also have a **Max reply length** (4096 tokens by default) and a **Repeat penalty**.
- **Thinking models**: thinking is turned off wherever the server allows it (on by default). If a model still reasons, it streams live into a collapsible "Thinking…" panel (saved with the entry).

## Requirements

- Windows (for the `start.cmd` launcher; see below for other systems)
- At least one local LLM server:
  - [Ollama](https://ollama.com) (default `http://localhost:11434`), or
  - [LM Studio](https://lmstudio.ai) with its server started (Developer tab, default `http://localhost:1234`) and **Enable CORS** turned on in the server settings
- At least one model, and a **vision** model to translate images, e.g.:

```powershell
ollama pull qwen2.5vl:7b
```

## Extract Text First (OCR + translation model)

Turn on **Extract Text First** and a second row appears under the model picker, tagged **OCR**: its own server and model (any vision model; a small OCR model such as PaddleOCR-VL works well, and is picked by default when nothing was chosen yet). With images attached:

1. the **OCR model** reads the text in each image (one request per image, in reading order; with Manga-Translation on it gets the manga reading rules);
2. that text (plus anything you typed) is sent to the **translation model** as plain text, with the usual format and switches.

Under the row, an **OCR Extra prompt** box adds your own instructions to the OCR prompt only (e.g. "Ignore the furigana" or "The text is vertical"); it is remembered between sessions and kept with each entry. The normal Extra prompt goes to the translation model only.

The result card shows the text that was read in an **OCR · Extracted text** panel, and **Prompt sent** shows both requests. The translation model doesn't need vision, so a strong text-only model can translate what a small OCR model reads. PDFs work too: scanned pages and the images inside pages are read by the OCR model, text pages are translated as usual.

**Load models** chooses how the two models share memory:

- **Both at once** (default): both stay loaded; faster when they fit in VRAM/RAM together.
- **One at a time**: before each step the other model is unloaded, so only one is in memory. For a PDF, every page is read by the OCR model first, then the OCR model is unloaded and everything is translated (instead of swapping models on every page).

Entries translated this way keep the extracted text and the OCR model in History, and reopening one turns the switch back on with that model.

## Model settings (⚙)

Click **⚙** next to the model picker. Settings are saved per server; *Reset to defaults* restores them. Empty fields mean "let the server decide".

| | Ollama (sent with every request) | LM Studio (applied by (re)loading the model) |
|---|---|---|
| Disable thinking | `think: false` | native chat API with `reasoning: "off"` |
| Context length | 8192 | 8192 |
| GPU / CPU | GPU layers: auto · CPU threads: auto | flash attention: on · KV cache in GPU memory: on |
| Batches | batch size: auto (512) | evaluation 2048 · physical 512 |
| Other | keep loaded for 30m · temperature | max concurrent predictions 1 · experts per token: model default · temperature |
| Replies | max reply length 4096 tokens (`num_predict`) · repeat penalty: model default | max reply length 4096 (`max_output_tokens`) · repeat penalty: model default |

With **Load models with these settings** on (default), the app checks how LM Studio has the model loaded before translating and reloads it if the settings differ (a big model takes ~20 s; the result area says so).

**Settings that can't be set from another app** (tested against the real APIs):

- **LM Studio**: *GPU Offload*, *Number of layers for which to force MoE weights onto CPU*, *CPU Thread Pool Size*, *K/V cache quantization*, *Keep Model in Memory*, *mmap* exist only in LM Studio's load dialog (its load API rejects them). For a big MoE model on 8 GB of VRAM set, once, in the model's settings: GPU Offload **max**, force MoE weights onto CPU **max**, CPU threads = your physical cores, then tick **Remember settings**. Those two MoE lines are LM Studio's version of llama.cpp's `-ot ".ffn_.*_exps.=CPU"`: the experts go to system RAM, while attention, the KV cache and the **vision encoder** stay in VRAM. The ⚙ panel lists the recommended values too.
- **Ollama**: flash attention and KV cache type are server-wide (`setx OLLAMA_FLASH_ATTENTION 1`, `setx OLLAMA_KV_CACHE_TYPE q8_0`, then restart Ollama), and Ollama has no way to keep only the MoE experts in RAM (it splits whole layers). For 30B+ MoE models on 8 GB, LM Studio is the better choice.

**Thinking**: on LM Studio, the OpenAI-style `enable_thinking: false` works for Gemma 4 but is ignored by Qwen3.5 (it reasoned for 70 s+ and never answered), while LM Studio's native chat with `reasoning: "off"` made Qwen3.5 answer in about a second. The app therefore uses the native API on LM Studio and sends `enable_thinking: false` only to other OpenAI-compatible servers. On Ollama, hybrid models obey `think: false`; "thinking-only" models (e.g. Qwen3-VL *Thinking*) can't be stopped.

**Models that repeat themselves**: some models (even big ones) occasionally fall into a loop, writing the same block until the context is full, often after copying the prompt's `[placeholders]`. The app watches every reply (translations, OCR, PDF pages): when the end of the reply is the same block repeated 3+ times, or a line of 20+ characters appears 5 times among the last 40 lines, it cancels the request, keeps the first copy and shows a warning (PDF pages get a note). The prompt also tells the model to replace the bracketed descriptions instead of copying them. If a model loops often, try a repeat penalty of 1.1–1.15 or a lower temperature (0.2–0.4) in ⚙.

## Translating PDFs

Drop a PDF on the input box (or use **Choose files**). The text box is replaced by a PDF panel:

- **Pages**: *All pages* (default) or *From … to …*.
- **Output**: *Show in the app* (the translation appears page by page as it's done) or *Translated PDF* (when finished, the print dialog opens: choose **Save as PDF**).

PDFs are translated in **book mode**: one page at a time, translation only (no romanization or notes), with the end of the previous page given as context so names and tone stay consistent. The three switches don't apply and are disabled.

- **Text pages** are extracted with pdf.js and work with any model.
- **Images** inside a page are kept as they are. With a vision model, the text inside each image is transcribed and translated, and the translated PDF gets an **Image notes** page right after that page.
- **Scanned pages** (no text layer) are read by a vision model from an image of the page. Pages that are mostly a picture are kept as images instead.
- A text-only model still translates the text; scanned pages and image notes are skipped (the app tells you).

**Font & layout of the translated PDF** (in the PDF panel, and in the result card after translating): font (serif, book serif, sans-serif, humanist, monospace or any installed font by name), size, weight, line spacing, alignment, first-line indent, paragraph spacing, page size (printer default, A4, A5, B5, Letter), margins, and whether the original page numbers are shown. A sample line previews the font. The settings are remembered and also apply to **Save as PDF** from History and to the HTML export, so you can change them and print the same translation again.

The translated PDF has a title page, then one page per source page. It's produced through the browser's print dialog, so every script prints with your system fonts. Every PDF translation is saved in History as one entry: reopen it to read it, **Save as PDF** again, or **Export** it as HTML. The original PDF isn't stored.

Speed: an 8B model takes a few seconds per text page on a mid-range GPU (about 3 s/page in testing), plus a few seconds per image. A 300-page novel is roughly 15–30 minutes. Thinking models are much slower.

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
- **LM Studio**: its native REST API: `GET /api/v1/models` (vision, reasoning options, loaded instances), `POST /api/v1/models/load` / `unload` (model settings), `POST /api/v1/chat` streams the reply (images as data URLs, `reasoning: "off"`).
- **Other OpenAI-compatible servers** (and older LM Studio): `GET /v1/models`, `POST /v1/chat/completions` (images as `image_url` data URLs, `enable_thinking: false`).

The prompt is built from the selected languages and switches (open **Prompt sent** under the result to see it). With Extract Text First, the OCR model gets its own prompt (transcribe only, `NO_TEXT` when there's nothing to read) and its server's Model settings.

History lives in the browser's IndexedDB and preferences (server, model per server, OCR server and model, languages, Translation only, Advanced explanation, Extract Text First, the models used last) in localStorage, both tied to `http://localhost:8765`. Clearing site data for that address erases the history.

## Project structure

```
index.html            markup
config.json           LLM servers shown in the Server picker
start.cmd, serve.ps1  launcher + static server (localhost only, serves the app's file types only)
css/                  base, layout, history, translator, export, book (translated PDF) styles
docs/                 README screenshot
vendor/pdfjs/         pdf.js 6.5.438 (Mozilla, Apache-2.0): library, worker, CJK character maps, fonts, decoders
js/
  app.js              entry point: translate, open entry, shortcuts
  editor.js           server/model/language pickers, images, switches, warnings
  models.js           model sorting and labels (size, capability icons)
  loop-guard.js       stops replies that repeat themselves
  romanize.js         redoes a Romanization field that still holds the original script
  ocr.js              Extract Text First: OCR server/model row, OCR prompt and request, one-at-a-time loading
  model-settings.js   ⚙ Model settings panel (per server, defaults for 8 GB VRAM + 64 GB RAM)
  output.js           result rendering, thinking panel, copy
  history-panel.js    history list, selection, delete, export button
  prompt.js           prompt building and reply clean-up
  backends/           index.js (reads config.json), ollama.js, openai.js, stream.js
  pdf/                reader.js (pdf.js), book.js (page-by-page translation), prompts.js,
                      panel.js (PDF options), print.js (translated PDF / HTML), style.js (font & layout)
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
