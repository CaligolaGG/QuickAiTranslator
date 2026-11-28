// OpenAI-compatible API (LM Studio, llama.cpp server, vLLM…): GET /v1/models, POST /v1/chat/completions (SSE stream).
// For LM Studio, its REST endpoint /api/v0/models is also used to tell vision models apart.

import { readLines, errorText } from "./stream.js";
import { jpegUrl } from "../images.js";

export function openAiBackend(name, url) {
  const isLmStudio = /lm\s*studio/i.test(name);

  return {
    name,
    url,
    kind: "openai",

    // Returns [{ name, vision, thinking }]. vision is null when the server can't tell.
    async fetchModels() {
      // LM Studio: /api/v0/models reports type "llm" | "vlm" | "embeddings".
      const rich = await fetch(`${url}/api/v0/models`);
      if (rich.ok) {
        const data = await rich.json();
        return (data.data || [])
          .filter((m) => m.type !== "embeddings")
          .map((m) => ({ name: m.id, vision: m.type === "vlm", thinking: false }))
          .sort((a, b) => (b.vision - a.vision) || a.name.localeCompare(b.name));
      }
      // Generic OpenAI-compatible server.
      const res = await fetch(`${url}/v1/models`);
      if (!res.ok) throw new Error(await errorText(res));
      const data = await res.json();
      return (data.data || [])
        .filter((m) => !/embed/i.test(m.id))
        .map((m) => ({ name: m.id, vision: null, thinking: false }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },

    // Streams the reply: onText for the answer, onThinking for reasoning sent separately
    // (LM Studio's `reasoning_content`; inline <think> tags are handled by the output renderer).
    async streamChat({ model, prompt, images }, { signal, onText, onThinking }) {
      const content = images.length
        ? [{ type: "text", text: prompt }, ...images.map((b64) => ({ type: "image_url", image_url: { url: jpegUrl(b64) } }))]
        : prompt;

      const res = await fetch(`${url}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: model.name, messages: [{ role: "user", content }], stream: true }),
        signal,
      });
      if (!res.ok) throw new Error(await errorText(res));

      // Server-sent events: "data: {json}" lines, ending with "data: [DONE]".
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
    },

    unreachableHint: isLmStudio
      ? `Can't reach LM Studio at <code>${url}</code>. In LM Studio open the Developer tab, start the server and turn on <b>Enable CORS</b> in its settings, then press ↻.`
      : `Can't reach <code>${url}</code>. Make sure the server is running and allows requests from this page (CORS), then press ↻.`,
  };
}
