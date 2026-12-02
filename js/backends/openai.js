// LM Studio and other OpenAI-compatible servers (llama.cpp server, vLLM…).
//
// LM Studio (detected by its native REST API, /api/v1/*) is used through that API because it's the only way to:
// - turn reasoning off reliably: POST /api/v1/chat with `reasoning: "off"` (Qwen3.5 ignores the OpenAI-style
//   `enable_thinking: false` and reasons for minutes; with "off" it answers in about a second),
// - load models with settings: POST /api/v1/models/load, /api/v1/models/unload.
// Older LM Studio versions and other servers use /v1/models and /v1/chat/completions.

import { readLines, errorText } from "./stream.js";
import { jpegUrl } from "../images.js";
import { loadConfigFrom } from "../model-settings.js";

const isSet = (v) => v !== null && v !== undefined && v !== "";

export function openAiBackend(name, url) {
  const backend = {
    name,
    url,
    kind: "openai",
    isLmStudio: /lm\s*studio/i.test(name), // also set when the native API answers
    native: false,                         // LM Studio /api/v1 available

    // Returns [{ name, size, params, vision, thinking, tools, moe, reasoningOff, maxContext }] (the editor sorts them).
    // vision is null when the server can't tell; size is 0 when unknown.
    async fetchModels() {
      const v1 = await fetch(`${url}/api/v1/models`).catch(() => null);
      if (v1?.ok) {
        const data = await v1.json();
        if (Array.isArray(data.models)) {
          backend.native = backend.isLmStudio = true;
          return data.models
            .filter((m) => m.type === "llm")
            .map((m) => {
              const reasoning = m.capabilities?.reasoning || m.reasoning;
              return {
                name: m.key,
                size: m.size_bytes || 0,
                params: m.params_string || "",
                vision: !!m.capabilities?.vision,
                thinking: !!reasoning,
                tools: !!m.capabilities?.trained_for_tool_use,
                // e.g. architecture "qwen35moe", params "35B-A3B" (35B total, 3B active)
                moe: /moe/i.test(m.architecture || "") || /-A\d/i.test(m.params_string || ""),
                reasoningOff: !!reasoning?.allowed_options?.includes("off"),
                maxContext: m.max_context_length || 0,
              };
            });
        }
      }
      backend.native = false;
      // Older LM Studio: /api/v0/models reports type "llm" | "vlm" | "embeddings".
      const v0 = await fetch(`${url}/api/v0/models`);
      if (v0.ok) {
        const data = await v0.json();
        return (data.data || [])
          .filter((m) => m.type !== "embeddings")
          .map((m) => ({ name: m.id, size: 0, vision: m.type === "vlm", thinking: false }));
      }
      // Generic OpenAI-compatible server.
      const res = await fetch(`${url}/v1/models`);
      if (!res.ok) throw new Error(await errorText(res));
      const data = await res.json();
      return (data.data || [])
        .filter((m) => !/embed/i.test(m.id))
        .map((m) => ({ name: m.id, size: 0, vision: null, thinking: false }));
    },

    // LM Studio: make sure the model is loaded with the Model settings' load config (reloads it if not).
    // onStatus(text) reports what's happening; resolves when the model is ready.
    async prepare(model, settings, { signal, onStatus = () => {} } = {}) {
      if (!backend.native || settings.applyLoad === false) return;
      const wanted = loadConfigFrom(settings);
      if (model.maxContext && wanted.context_length > model.maxContext) wanted.context_length = model.maxContext;

      const res = await fetch(`${url}/api/v1/models`, { signal });
      if (!res.ok) throw new Error(await errorText(res));
      const entry = (await res.json()).models?.find((m) => m.key === model.name);
      if (!entry) return;
      const instances = entry.loaded_instances || [];
      const matches = (inst) => Object.entries(wanted).every(([k, v]) => inst.config?.[k] === v);
      if (instances.some(matches)) return;

      for (const inst of instances) {
        onStatus(`Unloading ${model.name} to apply your model settings…`);
        await post("/api/v1/models/unload", { instance_id: inst.id }, signal);
      }
      onStatus(`Loading ${model.name} in LM Studio with your model settings… (big models take a while)`);
      await post("/api/v1/models/load", { model: model.name, ...wanted }, signal);
    },

    // LM Studio: unloads every loaded model instance (embeddings included). Other OpenAI-compatible servers
    // have no unload API, so nothing happens there. Resolves with the unloaded instance ids.
    async unloadAll() {
      const res = await fetch(`${url}/api/v1/models`).catch(() => null);
      if (!res?.ok) return [];
      const data = await res.json();
      if (!Array.isArray(data.models)) return [];
      const unloaded = [];
      for (const inst of data.models.flatMap((m) => m.loaded_instances || [])) {
        await post("/api/v1/models/unload", { instance_id: inst.id });
        unloaded.push(inst.id);
      }
      return unloaded;
    },

    // LM Studio: unloads every loaded instance of one model. Resolves with the unloaded instance ids.
    async unloadModel(name) {
      if (!backend.native) return [];
      const res = await fetch(`${url}/api/v1/models`);
      if (!res.ok) throw new Error(await errorText(res));
      const entry = (await res.json()).models?.find((m) => m.key === name);
      const ids = (entry?.loaded_instances || []).map((inst) => inst.id);
      for (const id of ids) await post("/api/v1/models/unload", { instance_id: id });
      return ids;
    },

    // Streams the reply: onText for the answer, onThinking for reasoning sent separately.
    async streamChat(request, handlers) {
      return backend.native ? nativeChat(request, handlers) : compatChat(request, handlers);
    },

    unreachableHint: /lm\s*studio/i.test(name)
      ? `Can't reach LM Studio at <code>${url}</code>. In LM Studio open the Developer tab, start the server and turn on <b>Enable CORS</b> in its settings, then press ↻.`
      : `Can't reach <code>${url}</code>. Make sure the server is running and allows requests from this page (CORS), then press ↻.`,
  };

  async function post(path, body, signal) {
    const res = await fetch(`${url}${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
    });
    if (!res.ok) throw new Error(await errorText(res));
    return res.json();
  }

  // LM Studio native chat (SSE with named events: reasoning.delta, message.delta, error, chat.end).
  async function nativeChat({ model, prompt, images, settings = {} }, { signal, onText, onThinking }) {
    const body = {
      model: model.name,
      input: images.length
        ? [{ type: "text", content: prompt }, ...images.map((b64) => ({ type: "image", data_url: jpegUrl(b64) }))]
        : prompt,
      stream: true,
      store: false, // don't keep the conversation in LM Studio
    };
    if (settings.disableThinking !== false && model.reasoningOff) body.reasoning = "off";
    if (isSet(settings.temperature)) body.temperature = settings.temperature;
    if (isSet(settings.max_tokens)) body.max_output_tokens = settings.max_tokens;
    if (isSet(settings.repeat_penalty)) body.repeat_penalty = settings.repeat_penalty;

    const res = await fetch(`${url}/api/v1/chat`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
    });
    if (!res.ok) throw new Error(await errorText(res));

    await readLines(res, (line) => {
      if (!line.startsWith("data:")) return;
      const ev = JSON.parse(line.slice(5));
      if (ev.type === "message.delta" && ev.content) onText(ev.content);
      else if (ev.type === "reasoning.delta" && ev.content) onThinking(ev.content);
      else if (ev.type === "error") throw new Error(ev.error?.message || "LM Studio error");
    });
    return { finishReason: "" };
  }

  // OpenAI-compatible chat (SSE "data: {json}" lines ending with "data: [DONE]").
  async function compatChat({ model, prompt, images, settings = {} }, { signal, onText, onThinking }) {
    const content = images.length
      ? [{ type: "text", text: prompt }, ...images.map((b64) => ({ type: "image_url", image_url: { url: jpegUrl(b64) } }))]
      : prompt;
    const body = { model: model.name, messages: [{ role: "user", content }], stream: true };
    if (settings.disableThinking !== false) {
      // Honoured by many chat templates (Qwen3, Gemma 4 in LM Studio); `reasoning_effort: "none"` is deliberately
      // not sent: it made Gemma 4 write its reasoning into the answer.
      body.enable_thinking = false;
      body.chat_template_kwargs = { enable_thinking: false };
    }
    if (isSet(settings.temperature)) body.temperature = settings.temperature;
    if (isSet(settings.max_tokens)) body.max_tokens = settings.max_tokens;
    if (isSet(settings.repeat_penalty)) body.repeat_penalty = settings.repeat_penalty; // llama.cpp / LM Studio name

    const res = await fetch(`${url}/v1/chat/completions`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
    });
    if (!res.ok) throw new Error(await errorText(res));

    let finishReason = "";
    await readLines(res, (line) => {
      if (!line.startsWith("data:")) return;
      const payload = line.slice(5).trim();
      if (payload === "[DONE]") return;
      const msg = JSON.parse(payload);
      if (msg.error) throw new Error(msg.error.message || String(msg.error));
      const delta = msg.choices?.[0]?.delta || {};
      const reasoning = delta.reasoning_content ?? delta.reasoning;
      if (reasoning) onThinking(reasoning);
      if (delta.content) onText(delta.content);
      if (msg.choices?.[0]?.finish_reason) finishReason = msg.choices[0].finish_reason;
    });
    return { finishReason }; // "length" = ran out of context / token limit
  }

  return backend;
}
