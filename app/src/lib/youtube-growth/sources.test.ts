import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

const found = (pattern: string, ...where: string[]) => { try { return execFileSync("grep", ["-rlE", "--include=*.ts", "--include=*.tsx", "--exclude=*.test.ts", "--exclude=*.test.tsx", pattern, ...where], { encoding: "utf8" }).trim().split("\n"); } catch (e) { if ((e as { status?: number }).status === 1) return []; throw e; } };
it("Q27: nothing in the app can start Google's daily reports", () => expect(found("youtubereporting|yt-analytics-monetary", "src")).toEqual([]));
it("Q22, Q28: the center asks no model, and talks to Google only in four places", () => {
  const zone = ["src/server/youtube-growth", "src/app/api/parent/youtube-growth"];
  expect(found("@/server/ai/|openai|anthropic|elevenlabs", ...zone)).toEqual([]);
  expect(found("https://[a-z.]*googleapis|https://accounts\\.google", ...zone).sort()).toEqual(["analytics/client", "auth/google", "catalog/links", "read/videos"].map(f => `src/server/youtube-growth/${f}.ts`));
});
