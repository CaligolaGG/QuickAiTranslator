// Stops a model that got stuck repeating itself (the same block over and over until the context is full).
// Some models, even big ones, fall into such loops; this guard works with every server, independent of the
// sampling settings (repeat penalty, max reply length) that may or may not prevent it.

const MIN_PERIOD = 12;    // characters: shorter repeats (e.g. "ーーー", "……") are normal text
const MAX_PERIOD = 1500;  // longest repeated block that is detected
const MIN_LOOP = 240;     // the repeats together must be at least this long…
const MIN_REPEATS = 3;    // …and the block must appear at least this many times in a row
const CHECK_EVERY = 120;  // characters of new text between checks

// If `text` ends with the same block repeated (see above), returns the length of the text keeping only the
// first copy; otherwise -1.
export function findLoop(text) {
  const max = Math.min(MAX_PERIOD, Math.floor(text.length / MIN_REPEATS));
  for (let p = MIN_PERIOD; p <= max; p++) {
    const repeats = Math.max(MIN_REPEATS, Math.ceil(MIN_LOOP / p));
    if (p * repeats > text.length) break;
    const block = text.slice(-p);
    let k = 1;
    while (k < repeats && text.slice(-(k + 1) * p, -k * p) === block) k++;
    if (k < repeats) continue;
    // Count every copy, then keep the text up to the end of the first one.
    while ((k + 1) * p <= text.length && text.slice(-(k + 1) * p, -k * p) === block) k++;
    const end = text.length - (k - 1) * p;
    const lineEnd = text.lastIndexOf("\n", end - 1); // don't stop in the middle of a line
    return lineEnd > end - p ? lineEnd : end;
  }
  return -1;
}

// Loops that drift a little (each copy slightly different) still repeat whole lines: a line of at least
// LINE_MIN characters seen LINE_REPEATS times among the last LINE_WINDOW lines counts as a loop.
// Returns where to cut (start of the line's second copy), or -1.
const LINE_MIN = 20;
const LINE_REPEATS = 5;
const LINE_WINDOW = 40;

export function findLineLoop(text) {
  const lines = [];
  let pos = text.length;
  while (pos > 0 && lines.length < LINE_WINDOW) {
    const start = text.lastIndexOf("\n", pos - 1) + 1;
    const line = text.slice(start, pos).trim();
    if (line) lines.push({ line, start });
    pos = start - 1;
  }
  const seen = new Map();
  for (const { line, start } of lines) {
    if (line.length < LINE_MIN) continue;
    const starts = seen.get(line) || [];
    starts.push(start);
    seen.set(line, starts);
    if (starts.length >= LINE_REPEATS) {
      // Cut before the second copy anywhere in the text (the first one may be a legitimate line).
      const first = text.indexOf(line);
      const second = text.indexOf(line, first + line.length);
      return text.lastIndexOf("\n", second) + 1 || second;
    }
  }
  return -1;
}

const findAnyLoop = (text) => {
  const exact = findLoop(text);
  return exact >= 0 ? exact : findLineLoop(text);
};

// Checks a growing text every CHECK_EVERY new characters; returns where to cut it (-1 between checks / no loop).
function loopChecker() {
  let checked = 0;
  return (s) => {
    if (s.length - checked < CHECK_EVERY) return -1;
    checked = s.length;
    return findAnyLoop(s);
  };
}

// backend.streamChat with the guard: when the reply starts looping the request is cancelled and the result
// has finishReason "repetition" and `text` = the reply without the repeats. `text` is the full reply otherwise.
// Looping reasoning (thinking models) is stopped too; it isn't part of the reply, so nothing is trimmed.
export async function streamChatGuarded(backend, request, { signal, onText = () => {}, onThinking = () => {} }) {
  const inner = new AbortController();
  const forward = () => inner.abort();
  signal?.addEventListener("abort", forward);
  const checkText = loopChecker();
  const checkThinking = loopChecker();
  let text = "";
  let thinking = "";
  let loopAt = -1;
  try {
    const result = await backend.streamChat(request, {
      signal: inner.signal,
      onText: (chunk) => {
        text += chunk;
        onText(chunk);
        if ((loopAt = checkText(text)) >= 0) inner.abort();
      },
      onThinking: (chunk) => {
        thinking += chunk;
        onThinking(chunk);
        if (checkThinking(thinking) >= 0) inner.abort();
      },
    });
    return { ...(result || {}), text };
  } catch (e) {
    if (e.name === "AbortError" && !signal?.aborted && inner.signal.aborted) {
      return { finishReason: "repetition", text: loopAt >= 0 ? text.slice(0, loopAt) : text };
    }
    throw e;
  } finally {
    signal?.removeEventListener("abort", forward);
  }
}
