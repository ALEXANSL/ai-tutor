import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

const found = (pattern: string, ...where: string[]) => { try { return execFileSync("grep", ["-rlE", "--include=*.ts", "--include=*.tsx", "--exclude=*.test.ts", "--exclude=*.test.tsx", pattern, ...where], { encoding: "utf8" }).trim().split("\n"); } catch (e) { if ((e as { status?: number }).status === 1) return []; throw e; } };
it("Q27: nothing in the app can start Google's daily reports", () => expect(found("youtubereporting|yt-analytics-monetary", "src")).toEqual([]));
it("Q22, Q28: only the marketing team asks a model, and talks to Google only in four places", () => {
  const zone = ["src/server/youtube-growth", "src/app/api/parent/youtube-growth"];
  expect(found("@/server/ai/|openai|anthropic|elevenlabs", ...zone).filter(f => !f.startsWith("src/server/youtube-growth/promo/"))).toEqual([]);
  // D-262: the team asks models, so nothing with Google's numbers may reach its folder (adr/youtube-growth.md, section 7).
  expect(found("/(analytics|read|imports|timeline|reports|store)/|connection\"", "src/server/youtube-growth/promo")).toEqual([]);
  expect(found("https://[a-z.]*googleapis|https://accounts\\.google", ...zone).sort()).toEqual(["analytics/client", "auth/google", "catalog/links", "read/videos"].map(f => `src/server/youtube-growth/${f}.ts`));
});
