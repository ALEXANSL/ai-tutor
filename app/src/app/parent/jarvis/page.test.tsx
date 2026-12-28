import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { JarvisOverview } from "./overview";
import { priorities } from "@/lib/jarvis";
import JarvisPage from "./page";

const guard = vi.hoisted(() => vi.fn());
vi.mock("@/server/auth/guards", () => ({ requireParentAccess: guard }));
vi.mock("@/app/actions/brainstorm", () => ({ createBrainstormAction: vi.fn() }));
vi.mock("@/app/actions/jarvis-task", () => ({ createTaskAction: vi.fn(), startTaskAction: vi.fn() }));
vi.mock("@/app/actions/jarvis-dev", () => ({ orderDevAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), redirect: vi.fn() }));
vi.mock("@/app/actions/mia-archive", () => ({ readVoice: vi.fn(), rememberVoice: vi.fn() }));
vi.mock("@/app/actions/mia-report", () => ({ channelReport: vi.fn() }));
vi.mock("@/app/actions/youtube", () => ({ makeNewsIssueNow: vi.fn() }));

it("guards the old URL before redirecting", async () => {
  guard.mockRejectedValueOnce(new Error("denied"));
  await expect(JarvisPage()).rejects.toThrow("denied");
});

it("renders the alert independently of the catalog without a second section menu", () => {
  const html = renderToStaticMarkup(<JarvisOverview waiting={[]} rooms={null} budget={{ spentUsd: 92, limitUsd: 100, month: "2026-12" }} />);
  expect(html).toContain("Не вдалося прочитати");
  expect(html).toContain("Залишилося до 10%");
  expect(html).not.toContain("Робочі розділи");
});

it("keeps rooms usable when the budget is missing", () => {
  const rooms = priorities([{ id: "abc", question: "Review", state: "paused", round: 1,
    createdAt: "2026-01-01", updatedAt: "2026-01-01", costUsd: 0 }]);
  const html = renderToStaticMarkup(<JarvisOverview waiting={[]} rooms={rooms} budget={null} />);
  expect(html).toContain("Дані бюджету недоступні");
  expect(html).not.toContain("<progress");
  expect(html).toContain("/parent/brainstorm/abc?origin=jarvis");
});

it("reserves the danger colour for the last 10% of the app budget", () => {
  const status = (spentUsd: number) => renderToStaticMarkup(
    <JarvisOverview waiting={[]} rooms={priorities([])} budget={{ spentUsd, limitUsd: 100, month: "2026-12" }} />
  );
  expect(status(75)).toContain("Залишилося до 25%");
  expect(status(89)).not.toContain("text-p-danger");
  expect(status(90)).toContain("text-p-danger");
});

it("shows what waits for the parent, stays quiet when nothing does, and never hides a failed read", () => {
  const show = (waiting: React.ComponentProps<typeof JarvisOverview>["waiting"]) => renderToStaticMarkup(<JarvisOverview waiting={waiting} rooms={priorities([])} budget={null} />);
  expect(show([])).not.toContain("Чекає на тебе");
  expect(show(null)).toContain("Не вдалося прочитати, що чекає");
  const html = show([{ key: "a", roomId: "r1", room: "Тема", kind: "idea", text: "Нічний режим", reason: "Спершу курс", since: "2027-01-10" }]);
  expect(html).toContain("Чекає на тебе: 1");
  expect(html).toContain('href="/parent/brainstorm/r1/memory#later"');
  expect(html).toContain("Спершу курс");
});

it("keeps what was done by itself apart from what waits, and says why it asks", () => {
  const show = (waiting: React.ComponentProps<typeof JarvisOverview>["waiting"]) => renderToStaticMarkup(<JarvisOverview rooms={priorities([])} budget={null} waiting={waiting} />);
  const item = { key: "a", roomId: "r1", room: "Тема", text: "T1. Крок", since: "2026-12-24" };
  const html = show([{ ...item, kind: "done" }]);
  expect(html).not.toContain("Чекає на тебе");
  expect(html).toContain("Виконано самостійно");
  expect(show([])).not.toContain("Виконано самостійно");
  expect(show([{ ...item, kind: "plan", reason: "Купити домен?" }])).toContain("Чому питаю: Купити домен?");
  const talk = show([{ ...item, kind: "talk", reason: "Висновок" }]);
  expect(talk).toContain('href="/parent/brainstorm/r1?origin=jarvis"');
  expect(talk).toContain("Поки тебе не було");
  // A plan is answered inside the conversation itself.
  expect(show([{ ...item, kind: "plan" }])).toContain('href="/parent/brainstorm/r1?origin=jarvis"');
});

it("puts the studios on one board and never reads a failure as calm", () => {
  const show = (work: React.ComponentProps<typeof JarvisOverview>["work"]) => renderToStaticMarkup(<JarvisOverview rooms={priorities([])} budget={null} waiting={[]} work={work} />);
  expect(show([])).toContain("Нічого не чекає на тебе");
  const failed = show(null);
  expect(failed).toContain("Не вдалося прочитати, що готують майстерні");
  expect(failed).not.toContain("Нічого не чекає на тебе");
  const html = show([
    { key: "a", section: "studio", href: "/parent/studio/a", title: "Дроби", status: "Готово до перегляду", turn: "you" },
    { key: "b", section: "scenario-studio", href: "/parent/scenario-studio/b", title: "Єгипет", status: "Аналізую тему", turn: "agents" },
    { key: "c", section: "course-studio", href: "/parent/studio/new?draft=c", title: "Космос", status: "Чернетка, не запущено", turn: "draft" },
  ]);
  expect(html).toContain("Чекає на тебе: 1 · у роботі: 1");
  expect(html).toContain("Потрібна твоя дія: 1");
  expect(html).toContain("Створено, ще не запущено");
});

