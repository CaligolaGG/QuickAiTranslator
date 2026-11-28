// Shared helpers for streaming HTTP responses from LLM servers.

// Calls onLine(line) for every non-empty line of a streamed response body.
export async function readLines(res, onLine) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  const flush = (final) => {
    let nl;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onLine(line);
    }
    if (final && buf.trim()) onLine(buf.trim());
  };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    flush(false);
  }
  flush(true);
}

// Best-effort error message from a failed response (JSON `error` field or plain text).
export async function errorText(res) {
  const text = await res.text();
  try {
    const err = JSON.parse(text).error;
    return (typeof err === "string" ? err : err?.message) || text;
  } catch {
    return text || `HTTP ${res.status}`;
  }
}
