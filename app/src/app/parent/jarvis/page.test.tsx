import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { JarvisOverview } from "./overview";
import { priorities } from "@/lib/jarvis";
import JarvisPage from "./page";

const guard = vi.hoisted(() => vi.fn());
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: guard }));

it("guards the old URL before redirecting", async () => {
  guard.mockRejectedValueOnce(new Error("denied"));
  await expect(JarvisPage()).rejects.toThrow("denied");
});

it("renders the alert independently of the catalog without a second section menu", () => {
  const html = renderToStaticMarkup(<JarvisOverview rooms={null} budget={{ spentUsd: 92, limitUsd: 100, month: "2026-12" }} />);
  expect(html).toContain("Не вдалося прочитати");
  expect(html).toContain("Залишилося до 10%");
  expect(html).not.toContain("Робочі розділи");
});

it("keeps rooms usable when the budget is missing", () => {
  const rooms = priorities([{ id: "abc", question: "Review", state: "paused", round: 1,
    createdAt: "2026-01-01", updatedAt: "2026-01-01", costUsd: 0 }]);
  const html = renderToStaticMarkup(<JarvisOverview rooms={rooms} budget={null} />);
  expect(html).toContain("Дані бюджету недоступні");
  expect(html).not.toContain("<progress");
  expect(html).toContain("/parent/brainstorm/abc?origin=jarvis");
});

it("reserves the danger colour for the last 10% of the app budget", () => {
  const status = (spentUsd: number) => renderToStaticMarkup(
    <JarvisOverview rooms={priorities([])} budget={{ spentUsd, limitUsd: 100, month: "2026-12" }} />
  );
  expect(status(75)).toContain("Залишилося до 25%");
  expect(status(89)).not.toContain("text-p-danger");
  expect(status(90)).toContain("text-p-danger");
});
