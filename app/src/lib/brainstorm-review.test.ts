import { describe, expect, it } from "vitest";
import { combinedVerdict, planTagOf, reviewComment, trimDiff, type ReviewBy } from "./brainstorm-review";

const rv = (by: ReviewBy["by"], verdict: ReviewBy["verdict"], sev?: "blocker" | "major" | "minor"): ReviewBy =>
  ({ by, verdict, summary: `${by} думає`, findings: sev ? [{ severity: sev, where: "app/x.ts", problem: "проблема", fix: "виправлення" }] : [], model: "m", costUsd: 0.1 });

describe("cross-review rules", () => {
  it("reads the plan tag and task from a PR title", () => {
    expect(planTagOf("[plan 0a1b2c3d T3] Карта")).toEqual({ tag: "0a1b2c3d", taskId: "T3" });
    expect(planTagOf("[Plan 0A1B2C3D] щось")).toEqual({ tag: "0a1b2c3d", taskId: null });
    expect(planTagOf("Fix bug")).toBeNull();
  });

  it("drops lock files and binaries and keeps the diff within budget", () => {
    const file = (p: string, n: number) => `diff --git a/${p} b/${p}\n${"+x\n".repeat(n)}`;
    const r = trimDiff(file("app/a.ts", 10) + file("package-lock.json", 5000) + file("app/big.ts", 5000) + file("logo.png", 3), 2000);
    expect(r.skipped).toEqual(["package-lock.json", "logo.png"]);
    expect(r.diff).toContain("app/a.ts");
    expect(r.diff).toContain("[файл скорочено]");
    expect(r.diff.indexOf("app/a.ts")).toBeLessThan(r.diff.indexOf("app/big.ts"));
    expect(r.diff.length).toBeLessThanOrEqual(2100);
    expect(r.truncated).toBe(true);
  });

  it("asks for changes when anyone has a blocker or major finding", () => {
    expect(combinedVerdict([rv("claude", "approve"), rv("gpt", "approve", "minor")])).toBe("approve");
    expect(combinedVerdict([rv("claude", "approve"), rv("gemini", "approve", "major")])).toBe("changes");
    expect(combinedVerdict([rv("gpt", "changes")])).toBe("changes");
  });

  it("writes one comment for the author agent and calls Codex only when it must fix", () => {
    const changes = reviewComment({ reviews: [rv("claude", "approve"), rv("gemini", "changes", "blocker")], missed: ["gpt"], taskId: "T2" }, "codex");
    expect(changes).toContain("задача T2");
    expect(changes).toContain("потрібні виправлення");
    expect(changes).toContain("🔴 Блокер `app/x.ts`");
    expect(changes).toContain("ChatGPT цього разу не відповів");
    expect(changes).toContain("@codex");
    expect(changes).not.toMatch(/\$|costUsd|model/);
    const ok = reviewComment({ reviews: [rv("claude", "approve")], taskId: null }, "codex");
    expect(ok).toContain("можна зливати");
    expect(ok).not.toContain("@codex");
  });
});
