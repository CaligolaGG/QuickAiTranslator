// Ollama native API: GET /api/tags, POST /api/chat (newline-delimited JSON stream).

import { readLines, errorText } from "./stream.js";

const THINKING_CONTEXT = 8192; // tokens

// Ollama `options` from the Model settings (empty fields = Ollama's automatic choice).
function requestOptions(model, settings, numCtx) {
  const options = {};
  // Thinking models can reason for thousands of tokens before answering and overflow Ollama's default
  // context (often 4096 tokens), ending with no answer, so they always get at least 8k.
  const ctx = Math.max(settings.num_ctx || 0, numCtx || 0, model.thinking ? THINKING_CONTEXT : 0);
  if (ctx) options.num_ctx = ctx;
  for (const key of ["num_gpu", "num_thread", "num_batch", "temperature", "num_predict", "repeat_penalty"]) {
    if (settings[key] !== null && settings[key] !== undefined && settings[key] !== "") options[key] = settings[key];
  }
  return options;
}

export function ollamaBackend(name, url) {
  return {
    name,
    url,
    kind: "ollama",

    // Returns [{ name, size, params, vision, thinking, tools, audio, moe }] (the editor sorts them).
    async fetchModels() {
      const res = await fetch(`${url}/api/tags`);
      if (!res.ok) throw new Error(await errorText(res));
      const data = await res.json();
      const models = (data.models || []).map((m) => {
        const caps = m.capabilities || [];
        return {
          name: m.name,
          size: m.size || 0,
          params: m.details?.parameter_size || "",
          vision: caps.includes("vision"),
          thinking: caps.includes("thinking"),
          tools: caps.includes("tools"),
          audio: caps.includes("audio"),
          moe: false,
        };
      });
      // MoE isn't in /api/tags; /api/show has "<arch>.expert_count" for mixture-of-experts models.
      await Promise.all(models.map(async (m) => {
        try {
          const show = await fetch(`${url}/api/show`, { method: "POST", body: JSON.stringify({ model: m.name }) });
          if (!show.ok) return;
          const info = (await show.json()).model_info || {};
          m.moe = Object.entries(info).some(([k, v]) => /\.expert_count$/.test(k) && v > 1);
        } catch {}
      }));
      return models;
    },

    // Streams the reply: onText for the answer, onThinking for the model's reasoning.
    // `settings` come from the Model settings panel; numCtx is a minimum context (PDF pages ask for 8k).
    async streamChat({ model, prompt, images, numCtx, settings = {} }, { signal, onText, onThinking }) {
      const message = { role: "user", content: prompt };
      if (images.length) message.images = images; // base64 without the data: prefix
      const body = { model: model.name, messages: [message], stream: true, options: requestOptions(model, settings, numCtx) };
      if (settings.keep_alive) body.keep_alive = /^-?\d+$/.test(settings.keep_alive) ? Number(settings.keep_alive) : settings.keep_alive;
      // Hybrid models (e.g. qwen3) skip reasoning with this; "thinking-only" models (e.g. qwen3-vl-thinking)
      // ignore it and still reason, which is streamed into the Thinking panel.
      if (model.thinking && settings.disableThinking !== false) body.think = false;

      const res = await fetch(`${url}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      });
      if (!res.ok) throw new Error(await errorText(res));

      let finishReason = "";
      await readLines(res, (line) => {
        const msg = JSON.parse(line);
        if (msg.error) throw new Error(msg.error);
        if (msg.message?.thinking) onThinking(msg.message.thinking);
        if (msg.message?.content) onText(msg.message.content);
        if (msg.done) finishReason = msg.done_reason || "";
      });
      return { finishReason }; // "length" = ran out of context / token limit
    },

    // Unloads every model Ollama has in memory (keep_alive: 0). Resolves with the unloaded names.
    async unloadAll() {
      const res = await fetch(`${url}/api/ps`);
      if (!res.ok) throw new Error(await errorText(res));
      const names = ((await res.json()).models || []).map((m) => m.name);
      const unloaded = [];
      for (const model of names) {
        // Chat models unload through /api/generate; embedding models only accept /api/embed.
        let ok = (await fetch(`${url}/api/generate`, { method: "POST", body: JSON.stringify({ model, keep_alive: 0 }) })).ok;
        if (!ok) ok = (await fetch(`${url}/api/embed`, { method: "POST", body: JSON.stringify({ model, input: "", keep_alive: 0 }) })).ok;
        if (ok) unloaded.push(model);
      }
      return unloaded;
    },

    // Unloads one model if Ollama has it in memory (asking for an unloaded one would load it first).
    async unloadModel(name) {
      const res = await fetch(`${url}/api/ps`);
      if (!res.ok) throw new Error(await errorText(res));
      if (!((await res.json()).models || []).some((m) => m.name === name)) return [];
      await fetch(`${url}/api/generate`, { method: "POST", body: JSON.stringify({ model: name, keep_alive: 0 }) });
      return [name];
    },

    unreachableHint: `Can't reach Ollama at <code>${url}</code>. Make sure Ollama is running, then press ↻.`,
  };
}
