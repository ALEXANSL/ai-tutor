import { describe, expect, it } from "vitest";
import { canonicalRedirect, strayOAuthReturn } from "./canonical-host";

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
  it("starts sign-in from an old page on the new domain", () => {
    expect(canonicalRedirect("ai-tutor-8zmb.vercel.app", "POST", "/auth/login", "")).toBe("https://aitutorua.com/auth/login");
    expect(canonicalRedirect("aitutorua.com", "POST", "/auth/login", "")).toBeNull();
  });
  it("leaves the new domain and preview URLs alone", () => {
    expect(canonicalRedirect("aitutorua.com", "GET", "/parent", "")).toBeNull();
    expect(canonicalRedirect("ai-tutor-8zmb-git-feature-ai-tutor18.vercel.app", "GET", "/parent", "")).toBeNull();
    expect(canonicalRedirect(null, "GET", "/", "")).toBeNull();
  });
});

describe("strayOAuthReturn (D-185)", () => {
  const q = (s: string) => new URLSearchParams(s);
  it("hands a Site URL landing with a code to the OAuth callback", () => {
    expect(strayOAuthReturn("/", q("code=abc-123_XYZ.def"))).toBe("/auth/callback?code=abc-123_XYZ.def");
    expect(strayOAuthReturn("/login", q("code=abcdefgh12"))).toBe("/auth/callback?code=abcdefgh12");
  });
  it("sends a provider error back to the login page", () => {
    expect(strayOAuthReturn("/", q("error=access_denied&error_description=x"))).toBe("/login?error=auth");
  });
  it("ignores normal pages, the callback itself and odd codes", () => {
    expect(strayOAuthReturn("/today", q(""))).toBeNull();
    expect(strayOAuthReturn("/auth/callback", q("code=abcdefgh12"))).toBeNull();
    expect(strayOAuthReturn("/api/eschool/sync", q("code=abcdefgh12"))).toBeNull();
    expect(strayOAuthReturn("/", q("code=<script>"))).toBeNull();
    expect(strayOAuthReturn("/login", q("error=auth"))).toBeNull();
  });
});
