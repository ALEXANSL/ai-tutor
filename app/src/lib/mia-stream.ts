// Only an entire JSON string can be spoken. Do not guess unfinished escapes.
export function openingPhrase(emit: (text: string) => void) {
  let buffer = "";
  let done = false;
  return (delta: string) => {
    if (done) return;
    buffer += delta;
    if (buffer.length > 4096) { done = true; return; }
    const match = /^\s*\{\s*"answerUk"\s*:\s*("(?:[^"\\]|\\.)*")\s*[,}]/u.exec(buffer);
    if (!match) return;
    done = true;
    let first: string;
    try { first = (JSON.parse(match[1]!) as string).trim(); } catch { return; }
    if (first.length <= 300 && /[\p{L}\p{N}]/u.test(first)) emit(first);
  };
}

/** Alex, 2026-12-28: a live talk for up to $5 a month. */
export const VOICE_MONTH_USD = 5;
/** The month's money for the live talk is spent. */
export const VOICE_LIMIT_STATUS = 402;
/** The longest line the online voice says at once. */
export const ONLINE_VOICE_CHARS = 400;
export class VoiceLimitError extends Error {}
/** Switched off for everyone (`MIA_VOICE_AI=disabled`). */
export class VoiceOffError extends VoiceLimitError {}

async function* lines(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      rest += decoder.decode(value, { stream: !done });
      const parts = rest.split(/\r?\n/);
      rest = parts.pop()!;
      for (const line of parts) yield line;
      if (done) { if (rest) yield rest; return; }
      if (rest.length > 1_000_000) throw new Error("Oversized voice event");
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Preserve the completed Responses object for ordinary validation and cost logging.
export async function responsesBody(body: ReadableStream<Uint8Array>, delta: (text: string) => void): Promise<unknown> {
  for await (const line of lines(body)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") break;
    const event = JSON.parse(data);
    if (event.type === "response.output_text.delta" && typeof event.delta === "string") delta(event.delta);
    if (event.type === "response.completed" && event.response?.status === "completed") return event.response;
    if (["error", "response.failed", "response.incomplete"].includes(event.type)) break;
  }
  throw new Error("Incomplete voice response");
}

export async function receiveVoice(response: Response, play: (text: string) => void) {
  if (response.status === VOICE_LIMIT_STATUS) throw new VoiceLimitError("Voice limit");
  if (response.status === 404) throw new VoiceOffError("Voice off");
  if (!response.ok) throw new Error("Voice unavailable");
  if (!response.headers.get("content-type")?.includes("application/x-ndjson")) {
    const { reply } = await response.json();
    if (typeof reply !== "string" || !reply.trim()) throw new Error("Empty reply");
    return { reply, rest: reply };
  }
  if (!response.body) throw new Error("Missing voice stream");
  let first = "";
  for await (const line of lines(response.body)) {
    if (!line.trim()) continue;
    const event = JSON.parse(line);
    if (event.limit) throw new VoiceLimitError("AI budget");
    if (event.error) break;
    if (typeof event.first === "string" && event.first && !first) {
      first = event.first;
      play(first);
    } else if (typeof event.reply === "string" && event.reply.trim() && event.reply.startsWith(first)) {
      return { reply: event.reply as string, rest: (event.reply as string).slice(first.length).trim() };
    } else break;
  }
  throw new Error("Voice stream interrupted");
}
