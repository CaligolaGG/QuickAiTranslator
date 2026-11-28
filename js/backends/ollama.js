// Ollama native API: GET /api/tags, POST /api/chat (newline-delimited JSON stream).

import { readLines, errorText } from "./stream.js";

const THINKING_CONTEXT = 8192; // tokens

export function ollamaBackend(name, url) {
  return {
    name,
    url,
    kind: "ollama",

    // Returns [{ name, vision, thinking }], vision models first.
    async fetchModels() {
      const res = await fetch(`${url}/api/tags`);
      if (!res.ok) throw new Error(await errorText(res));
      const data = await res.json();
      return (data.models || [])
        .map((m) => {
          const caps = m.capabilities || [];
          return { name: m.name, vision: caps.includes("vision"), thinking: caps.includes("thinking") };
        })
        .sort((a, b) => (b.vision - a.vision) || a.name.localeCompare(b.name));
    },

    // Streams the reply: onText for the answer, onThinking for the model's reasoning.
    // numCtx optionally sets the context size in tokens (PDF pages ask for 8k).
    async streamChat({ model, prompt, images, numCtx }, { signal, onText, onThinking }) {
      const message = { role: "user", content: prompt };
      if (images.length) message.images = images; // base64 without the data: prefix
      const body = { model: model.name, messages: [message], stream: true };
      // Thinking models can reason for thousands of tokens before answering and overflow Ollama's default
      // context (often 4096 tokens), ending with no answer. Give them more room, but not so much that an
      // 8B model stops fitting in 8 GB of VRAM (16k made it spill to the CPU and run ~3x slower).
      const ctx = numCtx || (model.thinking ? THINKING_CONTEXT : 0);
      if (ctx) body.options = { num_ctx: ctx };
      // Hybrid models (e.g. qwen3) skip reasoning with this; "thinking-only" models (e.g. qwen3-vl-thinking)
      // ignore it and still reason, which is streamed into the Thinking panel.
      if (model.thinking) body.think = false;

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

    unreachableHint: `Can't reach Ollama at <code>${url}</code>. Make sure Ollama is running, then press ↻.`,
  };
}
