// Ollama HTTP API: list local models and stream chat replies.

import { OLLAMA_URL } from "./config.js";

// Returns [{ name, vision, thinking }], vision models first.
export async function fetchModels() {
  const res = await fetch(`${OLLAMA_URL}/api/tags`);
  if (!res.ok) throw new Error(await errorText(res));
  const data = await res.json();
  return (data.models || [])
    .map((m) => {
      const caps = m.capabilities || [];
      return { name: m.name, vision: caps.includes("vision"), thinking: caps.includes("thinking") };
    })
    .sort((a, b) => (b.vision - a.vision) || a.name.localeCompare(b.name));
}

// Streams a /api/chat reply, calling onText for each piece of content.
// Rejects with an AbortError when `signal` is aborted.
export async function streamChat(body, { signal, onText }) {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, stream: true }),
    signal,
  });
  if (!res.ok) throw new Error(await errorText(res));

  // The response is newline-delimited JSON.
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.error) throw new Error(msg.error);
      if (msg.message?.content) onText(msg.message.content);
    }
  }
}

async function errorText(res) {
  const text = await res.text();
  try { return JSON.parse(text).error || text; } catch { return text || `HTTP ${res.status}`; }
}
