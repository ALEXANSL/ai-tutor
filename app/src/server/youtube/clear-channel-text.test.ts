import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { clearChannelText } from "./client";
import { ADULT_CHANNEL_ABOUT, ADULT_CHANNEL_KEYWORDS } from "@/lib/adult-channel";

function fakeFetch(channel: Record<string, unknown>) {
  const sent: unknown[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") { sent.push(JSON.parse(String(init.body))); return new Response("{}", { status: 200 }); }
    return new Response(JSON.stringify({ items: [{ id: "UCx", brandingSettings: { channel, image: { a: 1 } } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { impl, sent };
}

describe("undo on a channel connected by mistake (D-232a)", () => {
  it("empties our About and our keywords in YouTube's quoted format", async () => {
    const { impl, sent } = fakeFetch({ description: ADULT_CHANNEL_ABOUT, keywords: '"штучний інтелект" "chatgpt українською" "курс chatgpt" claude', country: "UA" });
    expect(await clearChannelText("t", ADULT_CHANNEL_ABOUT, ADULT_CHANNEL_KEYWORDS, impl)).toBe(true);
    expect(sent[0]).toMatchObject({ id: "UCx", brandingSettings: { channel: { description: "", keywords: "", country: "UA" }, image: { a: 1 } } });
  });

  it("keeps the owner's own text and keywords", async () => {
    const { impl, sent } = fakeFetch({ description: `Мій канал.\n\n${ADULT_CHANNEL_ABOUT}`, keywords: "подорожі, сім'я" });
    await clearChannelText("t", ADULT_CHANNEL_ABOUT, ADULT_CHANNEL_KEYWORDS, impl);
    expect(sent[0]).toMatchObject({ brandingSettings: { channel: { description: "Мій канал.", keywords: "подорожі, сім'я" } } });
  });
});
