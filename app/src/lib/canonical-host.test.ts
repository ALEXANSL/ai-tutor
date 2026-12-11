import { describe, expect, it } from "vitest";
import { canonicalRedirect } from "./canonical-host";

describe("canonicalRedirect (D-185)", () => {
  it("sends page visits on the old production host to aitutorua.com", () => {
    expect(canonicalRedirect("ai-tutor-8zmb.vercel.app", "GET", "/parent", "")).toBe("https://aitutorua.com/parent");
    expect(canonicalRedirect("AI-TUTOR-8ZMB.vercel.app", "GET", "/today", "?x=1")).toBe("https://aitutorua.com/today?x=1");
  });
  it("keeps API, auth and non-GET requests on the old host", () => {
    expect(canonicalRedirect("ai-tutor-8zmb.vercel.app", "POST", "/api/telegram/webhook", "")).toBeNull();
    expect(canonicalRedirect("ai-tutor-8zmb.vercel.app", "GET", "/api/eschool/sync", "")).toBeNull();
    expect(canonicalRedirect("ai-tutor-8zmb.vercel.app", "GET", "/auth/callback", "?code=1")).toBeNull();
    expect(canonicalRedirect("ai-tutor-8zmb.vercel.app", "POST", "/parent", "")).toBeNull();
  });
  it("leaves the new domain and preview URLs alone", () => {
    expect(canonicalRedirect("aitutorua.com", "GET", "/parent", "")).toBeNull();
    expect(canonicalRedirect("ai-tutor-8zmb-git-feature-ai-tutor18.vercel.app", "GET", "/parent", "")).toBeNull();
    expect(canonicalRedirect(null, "GET", "/", "")).toBeNull();
  });
});
