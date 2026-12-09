import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { channelKeywordList } from "./client";
import { channelKeywords } from "@/lib/youtube-metadata";

describe("channel keywords (Alex 2026-12-09)", () => {
  it("are short, comma-separated and never a course or lesson name", () => {
    const text = channelKeywordList([...channelKeywords(["Історія", "Українська література"], 6), "Здоров’я, безпека, добробут: Розвиток підлітка та пояснення домашнього завдання"]);
    expect(text).toContain("відеоуроки, уроки українською");
    expect(text).toContain("історія 6 клас");
    expect(text).not.toMatch(/добробут|"|:/);
    expect(text.length).toBeLessThanOrEqual(450);
    for (const k of text.split(", ")) expect(k.length).toBeLessThanOrEqual(30);
  });
});
