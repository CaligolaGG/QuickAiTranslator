// "Model settings" panel: advanced load / inference parameters per server, saved per server.
// Defaults are tuned for an 8 GB GPU + 64 GB RAM running big MoE models (experts in RAM, the rest in VRAM).
//
// What each server lets another app control (checked against the real APIs):
// - Ollama: per-request `options` (num_ctx, num_gpu, num_thread, num_batch, temperature) and `keep_alive`.
//   Flash attention / KV cache type are server-wide environment variables; there's no MoE-expert offload setting.
// - LM Studio: POST /api/v1/models/load accepts context_length, eval_batch_size, physical_batch_size, parallel,
//   flash_attention, num_experts, offload_kv_cache_to_gpu (anything else is rejected). GPU offload, "force MoE
//   weights onto CPU", CPU threads, KV cache quantization and mmap exist only in LM Studio's load dialog.

import { els, state } from "./state.js";
import { prefs } from "./storage.js";
import { escapeHtml } from "./utils.js";

const threads = navigator.hardwareConcurrency || 0;
const cores = threads ? Math.max(1, Math.round(threads / 2)) : 0;

const THINKING_FIELD = {
  key: "disableThinking", label: "Disable thinking", type: "bool", def: true,
};
const TEMPERATURE_FIELD = {
  key: "temperature", label: "Temperature", type: "float", def: null, placeholder: "model default", min: 0, max: 2, step: 0.1,
  hint: "Lower = more literal. 0.2–0.4 suits translation.",
};

// Against replies that loop (the same block over and over). The app also stops a looping reply by itself.
const MAX_TOKENS_HINT = "Longest reply, in tokens. Stops a model that loops or rambles; 4096 fits long explanations and PDF pages.";
const REPEAT_FIELD = {
  key: "repeat_penalty", label: "Repeat penalty", type: "float", def: null, placeholder: "model default", min: 0.8, max: 2, step: 0.05,
  hint: "Above 1 discourages repeating text. If a model gets stuck in loops try 1.1–1.15; higher values garble translations.",
};

const FIELDS = {
  ollama: [
    { ...THINKING_FIELD, hint: "Sends think: false. Hybrid models (e.g. qwen3) obey; “thinking-only” models can't be stopped." },
    { key: "num_ctx", label: "Context length", type: "int", def: 8192, min: 2048, step: 1024,
      hint: "Tokens for prompt + reply. 8k fits a PDF page or a few images. PDF pages always get at least 8k." },
    { key: "num_gpu", label: "GPU layers", type: "int", def: null, placeholder: "auto", min: 0,
      hint: "Layers kept in VRAM. Auto fits as many as possible; lower it if the model runs out of memory." },
    { key: "num_thread", label: "CPU threads", type: "int", def: null, placeholder: "auto", min: 1,
      hint: cores ? `For the layers on the CPU. Your CPU has ${threads} threads; ${cores} (physical cores) is usually fastest.` : "For the layers on the CPU." },
    { key: "num_batch", label: "Batch size", type: "int", def: null, placeholder: "512", min: 32, step: 32,
      hint: "Prompt tokens processed at once: bigger is faster on long prompts but uses more VRAM." },
    { key: "keep_alive", label: "Keep loaded for", type: "text", def: "30m", placeholder: "5m",
      hint: "After the last request (5m, 1h, -1 = always). Big models are slow to reload." },
    TEMPERATURE_FIELD,
    { key: "num_predict", label: "Max reply length", type: "int", def: 4096, placeholder: "unlimited", min: 256, step: 256, hint: MAX_TOKENS_HINT },
    REPEAT_FIELD,
  ],
  openai: [
    { ...THINKING_FIELD, hint: "LM Studio: chat with reasoning “off” (works even where enable_thinking is ignored, e.g. Qwen3.5). Other servers: enable_thinking: false." },
    { key: "applyLoad", label: "Load models with these settings", type: "bool", def: true, lmOnly: true,
      hint: "Before translating, (re)load the model in LM Studio if it isn't loaded with the settings below." },
    { key: "context_length", label: "Context length", type: "int", def: 8192, min: 2048, step: 1024, load: true, lmOnly: true,
      hint: "Tokens for prompt + reply. Raise it for long PDF pages with images (uses more memory)." },
    { key: "flash_attention", label: "Flash attention", type: "bool", def: true, load: true, lmOnly: true,
      hint: "Faster and lighter on memory." },
    { key: "offload_kv_cache_to_gpu", label: "KV cache in GPU memory", type: "bool", def: true, load: true, lmOnly: true,
      hint: "Keeps the context cache in VRAM (fast). Turn off only if VRAM is too tight." },
    { key: "eval_batch_size", label: "Evaluation batch size", type: "int", def: 2048, min: 32, step: 32, load: true, lmOnly: true,
      hint: "Prompt tokens per step; 2048 speeds up long prompts with CPU-side experts." },
    { key: "physical_batch_size", label: "Physical batch size", type: "int", def: 512, min: 32, step: 32, load: true, lmOnly: true },
    { key: "parallel", label: "Max concurrent predictions", type: "int", def: 1, min: 1, load: true, lmOnly: true,
      hint: "The app sends one request at a time, so 1 gives it all the memory." },
    { key: "num_experts", label: "Experts per token (MoE)", type: "int", def: null, placeholder: "model default", min: 1, load: true, lmOnly: true,
      hint: "Fewer = faster but worse translations. Leave empty." },
    TEMPERATURE_FIELD,
    { key: "max_tokens", label: "Max reply length", type: "int", def: 4096, placeholder: "unlimited", min: 256, step: 256, hint: MAX_TOKENS_HINT },
    REPEAT_FIELD,
  ],
};

// Settings that only exist outside the app: shown as instructions with the recommended values.
const GUIDE = {
  ollama: `
    <p><b>Server settings</b> (apply to all models): run these once, then quit and restart Ollama.</p>
    <pre>setx OLLAMA_FLASH_ATTENTION 1
setx OLLAMA_KV_CACHE_TYPE q8_0</pre>
    <p>Ollama has no setting to keep only the MoE experts in RAM: it splits whole layers between GPU and CPU.
    For big MoE models (30B+) on 8 GB of VRAM, LM Studio is much faster.</p>`,
  lmstudio: `
    <p><b>Set once in LM Studio</b> (they can't be set from another app). In <i>My Models</i>, open the model's settings
    (or the load dialog), enable <i>Show advanced settings</i>, set:</p>
    <ul>
      <li><b>GPU Offload</b>: max (all layers)</li>
      <li><b>Number of layers for which to force MoE weights onto CPU</b>: max (all layers)</li>
      <li><b>CPU Thread Pool Size</b>: ${cores || "your physical core count"}</li>
      <li><b>K / V Cache Quantization Type</b>: Q8_0 (optional, halves the cache)</li>
      <li><b>Keep Model in Memory</b> and <b>Try mmap()</b>: on</li>
    </ul>
    <p>then tick <b>Remember settings</b>. The two MoE lines are LM Studio's version of
    <code>-ot ".ffn_.*_exps.=CPU"</code>: the experts go to RAM, while attention, the KV cache and the
    <b>vision encoder</b> stay in VRAM. The app's own settings above are applied on top when it loads the model.</p>`,
  openai: `<p>This server uses the OpenAI-compatible API: only temperature, reply length, repeat penalty and the thinking switch apply.
    Load settings are configured in the server itself.</p>`,
};

const isLmStudio = (backend) => backend?.kind === "openai" && backend.isLmStudio;
const fieldsFor = (backend) => (FIELDS[backend.kind] || []).filter((f) => !f.lmOnly || isLmStudio(backend));
const prefKey = (backend) => `modelSettings:${backend.name}`;

// Current settings for a server: defaults + saved overrides.
export function getModelSettings(backend = state.backend) {
  if (!backend) return {};
  let saved = {};
  try { saved = JSON.parse(prefs.get(prefKey(backend), "{}")) || {}; } catch {}
  const out = {};
  for (const f of FIELDS[backend.kind] || []) out[f.key] = f.key in saved ? saved[f.key] : f.def;
  return out;
}

// LM Studio load config from the settings (only the fields its load API accepts; empty = model default).
export function loadConfigFrom(settings) {
  const config = {};
  for (const f of FIELDS.openai) {
    if (f.load && settings[f.key] !== null && settings[f.key] !== undefined && settings[f.key] !== "") config[f.key] = settings[f.key];
  }
  return config;
}

function save(backend, settings) {
  prefs.set(prefKey(backend), JSON.stringify(settings));
}

// ---------- panel ----------
export function initModelSettings() {
  els.settingsBtn.onclick = () => {
    const open = els.settingsPanel.classList.toggle("hidden") === false;
    els.settingsBtn.classList.toggle("active", open);
    if (open) renderModelSettings();
  };
}

export function renderModelSettings() {
  const backend = state.backend;
  if (!backend || els.settingsPanel.classList.contains("hidden")) return;
  const settings = getModelSettings(backend);
  const guide = backend.kind === "ollama" ? GUIDE.ollama : isLmStudio(backend) ? GUIDE.lmstudio : GUIDE.openai;

  els.settingsPanel.innerHTML = `
    <div class="ms-head">
      <h3>Model settings · ${escapeHtml(backend.name)}</h3>
      <button class="link-btn" data-reset>Reset to defaults</button>
    </div>
    <div class="ms-grid">${fieldsFor(backend).map((f) => fieldHtml(f, settings[f.key])).join("")}</div>
    <details class="ms-guide"><summary>Settings to set outside the app</summary>${guide}</details>`;

  els.settingsPanel.querySelectorAll("[data-key]").forEach((input) => {
    input.addEventListener(input.type === "checkbox" ? "change" : "input", () => {
      const f = fieldsFor(backend).find((x) => x.key === input.dataset.key);
      const next = getModelSettings(backend);
      next[f.key] = readValue(f, input);
      save(backend, next);
    });
  });
  els.settingsPanel.querySelector("[data-reset]").onclick = () => {
    prefs.set(prefKey(backend), "{}");
    renderModelSettings();
  };
}

function fieldHtml(f, value) {
  const hint = f.hint ? `<div class="ms-hint">${escapeHtml(f.hint)}</div>` : "";
  if (f.type === "bool") {
    return `<label class="ms-field ms-bool">
        <span class="switch"><input type="checkbox" data-key="${f.key}" ${value ? "checked" : ""}><span class="track"></span></span>
        <span><span class="ms-label">${escapeHtml(f.label)}</span>${hint}</span>
      </label>`;
  }
  const attrs = [
    f.type === "text" ? 'type="text"' : 'type="number"',
    f.min !== undefined ? `min="${f.min}"` : "",
    f.max !== undefined ? `max="${f.max}"` : "",
    f.step !== undefined ? `step="${f.step}"` : f.type === "float" ? 'step="0.1"' : "",
    f.placeholder ? `placeholder="${escapeHtml(f.placeholder)}"` : "",
  ].join(" ");
  return `<label class="ms-field">
      <span class="ms-label">${escapeHtml(f.label)}</span>
      <input ${attrs} data-key="${f.key}" value="${value === null || value === undefined ? "" : escapeHtml(String(value))}">
      ${hint}
    </label>`;
}

function readValue(f, input) {
  if (f.type === "bool") return input.checked;
  const raw = input.value.trim();
  if (raw === "") return null; // empty = server / model default
  if (f.type === "text") return raw;
  const n = f.type === "int" ? parseInt(raw, 10) : parseFloat(raw);
  return Number.isFinite(n) ? n : null;
}
