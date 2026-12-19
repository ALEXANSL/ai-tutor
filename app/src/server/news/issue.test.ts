import { describe, expect, it, vi } from "vitest";
vi.mock("@/server/ai/router", () => ({ callStructured: vi.fn(), defaultRouterDeps: {} }));
vi.mock("@/server/supabase/clients", () => ({ createServiceClient: vi.fn() }));
vi.mock("@/server/db/family-scope", () => ({ forFamily: vi.fn() }));
vi.mock("@/server/youtube/course-publish", () => ({ queueNewsOnYouTube: vi.fn() }));
vi.mock("@/server/decks/lesson-deck", () => ({ queueLessonDeck: vi.fn(), scheduleDeck: vi.fn() }));
vi.mock("@/server/decks/store", () => ({ getDeck: vi.fn(), updateDeck: vi.fn() }));
vi.mock("@/server/decks/backup", () => ({ saveDeckBackup: vi.fn() }));
vi.mock("@/server/studio/course", () => ({ ensureCourse: vi.fn() }));
vi.mock("@/server/quality/rules", () => ({ ownerRules: async () => "" }));
import { fetchSourcePage } from "./issue";

const article = `<html><body><article><h1>Memory for Claude</h1><p>${"Claude can now remember your projects. ".repeat(20)}</p></article></body></html>`;
const reply = (body: string, status = 200, type = "text/html; charset=utf-8") => vi.fn(async () => new Response(body, { status, headers: { "content-type": type } })) as unknown as typeof fetch;

describe("source page for the fact check (D-237)", () => {
  it("returns the article text", async () => {
    expect(await fetchSourcePage("https://www.anthropic.com/news/memory", reply(article))).toContain("Claude can now remember your projects.");
  });
  it("treats a bot wall, an error, a PDF or an unsafe address as unreadable", async () => {
    expect(await fetchSourcePage("https://openai.com/index/x", reply(`<html><title>Just a moment...</title>${"x ".repeat(400)}</html>`))).toBeNull();
    expect(await fetchSourcePage("https://openai.com/index/x", reply(article, 403))).toBeNull();
    expect(await fetchSourcePage("https://arxiv.org/pdf/1", reply("%PDF", 200, "application/pdf"))).toBeNull();
    const never = vi.fn() as unknown as typeof fetch;
    expect(await fetchSourcePage("http://169.254.169.254/latest", never)).toBeNull();
    expect(never).not.toHaveBeenCalled();
  });
});

describe("redirects of a source page (D-237)", () => {
  it("follows a safe redirect and refuses one to an internal address", async () => {
    const hop = vi.fn(async (url: string) => url.includes("old") ? new Response("", { status: 301, headers: { location: "https://www.anthropic.com/news/memory" } })
      : new Response(article, { status: 200, headers: { "content-type": "text/html" } })) as unknown as typeof fetch;
    expect(await fetchSourcePage("https://anthropic.com/old", hop)).toContain("Claude can now");
    const evil = vi.fn(async () => new Response("", { status: 302, headers: { location: "http://169.254.169.254/" } })) as unknown as typeof fetch;
    expect(await fetchSourcePage("https://example.com/a", evil)).toBeNull();
  });
});
