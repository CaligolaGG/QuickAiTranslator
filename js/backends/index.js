// LLM servers from config.json: { "<name>": "<url>", ... }.
// A name containing "Ollama" uses the Ollama API; any other name uses the OpenAI-compatible API (LM Studio etc.).

import { ollamaBackend } from "./ollama.js";
import { openAiBackend } from "./openai.js";

const DEFAULT_SERVERS = {
  Ollama: "http://localhost:11434",
  LmStudio: "http://localhost:1234",
};

export function createBackend(name, url) {
  const clean = String(url).trim().replace(/\/+$/, "");
  return /ollama/i.test(name) ? ollamaBackend(name, clean) : openAiBackend(name, clean);
}

// Resolves with { backends, error }. Falls back to the defaults if config.json is missing or invalid.
export async function loadBackends() {
  let servers = DEFAULT_SERVERS;
  let error = "";
  try {
    const res = await fetch("config.json", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const entries = Object.entries(json).filter(([, url]) => typeof url === "string" && /^https?:\/\//i.test(url.trim()));
    if (!entries.length) throw new Error("no valid servers");
    servers = Object.fromEntries(entries);
  } catch (e) {
    error = `Couldn't read <code>config.json</code> (${e.message}); using the default servers.`;
  }
  return { backends: Object.entries(servers).map(([name, url]) => createBackend(name, url)), error };
}
