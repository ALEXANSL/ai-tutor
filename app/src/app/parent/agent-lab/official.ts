// Server-side adapter. Only reviewed feed IDs can be resolved. Caller supplies
// transport; the demo never imports this file. A digest detects changes, not truth.
export const feeds = {
  openai: "https://openai.com/news/rss.xml",
  google: "https://blog.google/technology/ai/rss/",
  microsoft: "https://www.microsoft.com/en-us/ai/blog/feed/",
} as const;

export async function readRevision(id: string, request: typeof fetch): Promise<string> {
  if (!Object.hasOwn(feeds, id)) throw new Error("Unknown publisher");
  const url = feeds[id as keyof typeof feeds];
  const response = await request(url, {
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(8000),
  });
  if (
    response.status !== 200 ||
    !response.body ||
    !/^(application\/(rss\+xml|atom\+xml|xml)|text\/xml)(;|$)/i.test(
      response.headers.get("content-type") ?? "",
    )
  ) {
    await response.body?.cancel();
    throw new Error("Feed unavailable");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 2000000) throw new Error("Oversized feed");
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    await reader.cancel();
  }
  if (!/<(rss|feed)\b/i.test(body) || !/<(item|entry)\b/i.test(body) || !/<\/(rss|feed)>\s*$/i.test(body))
    throw new Error("Incomplete feed");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
