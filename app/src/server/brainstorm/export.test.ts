import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { exportToGithub } from "./export";
import { newSession } from "@/lib/brainstorm";

const s = { ...newSession("abcdef12-0000-4000-8000-000000000000", "Питання", 5, "2026-12-07T21:00:00.000Z"), state: "paused" as const };

describe("brainstorm transcript to the repo (D-152)", () => {
  afterEach(() => { delete process.env.GITHUB_BRAINSTORM_TOKEN; });

  it("does nothing without a token", async () => {
    const f = vi.fn();
    expect(await exportToGithub(s, f)).toEqual({ status: "off" });
    expect(f).not.toHaveBeenCalled();
  });

  it("updates the existing file with its sha on main", async () => {
    process.env.GITHUB_BRAINSTORM_TOKEN = "t";
    const f = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ sha: "abc" }), { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const r = await exportToGithub(s, f);
    expect(r).toMatchObject({ status: "ok", path: "docs/brainstorm/2026-12-07-abcdef12.md" });
    const body = JSON.parse(f.mock.calls[1]![1].body);
    expect(body).toMatchObject({ branch: "main", sha: "abc" });
    expect(Buffer.from(body.content, "base64").toString("utf8")).toContain("## Питання Алекса\n\nПитання");
  });

  it("creates a new file and reports GitHub errors", async () => {
    process.env.GITHUB_BRAINSTORM_TOKEN = "t";
    const f = vi.fn().mockResolvedValueOnce(new Response("", { status: 404 })).mockResolvedValueOnce(new Response("", { status: 403 }));
    expect(await exportToGithub(s, f)).toEqual({ status: "error", message: "GitHub 403" });
    expect(JSON.parse(f.mock.calls[1]![1].body).sha).toBeUndefined();
  });
});
