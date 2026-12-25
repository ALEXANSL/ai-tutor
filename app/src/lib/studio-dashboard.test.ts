import { expect, it } from "vitest";
import { studioDashboard, type DashboardDeckRow, type DashboardProjectRow } from "./studio-dashboard";

const project = (id: string, extra: Partial<DashboardProjectRow>): DashboardProjectRow => ({ id, updated_at: "2026-12-12T10:00:00Z", title: `Урок ${id}`, requestTitle: null, subjectId: "m", subjectName: null,
  state: "generating", phase: "author", cursor: 0, lessonCount: 1, output: null, publication: null, ...extra });
const deck = (id: string, extra: Partial<DashboardDeckRow>): DashboardDeckRow => ({ id, updated_at: "2026-12-12T11:00:00Z", title: `Презентація ${id}`, subjectId: "m", state: "processing", published: false, video: null, ...extra });

it("sorts the Studio into being prepared, ready for the parent and needing attention", () => {
  const view = studioDashboard([
    project("a", {}), project("b", { state: "ready" }), project("c", { state: "failed" }), project("d", { state: "published" }),
    project("e", { state: "ready", output: "presentation" }), project("f", { state: "planning", phase: "plan", lessonCount: 8 }),
  ], [
    deck("x", {}), deck("y", { state: "ready" }), deck("z", { state: "ready", published: "true" }), deck("w", { state: "error" }), deck("v", { state: "ready", video: "pending" }),
  ], new Map([["m", "Математика"]]), new Map([["x", { steps: ["План уроку", "Сценарій"], active: 1, detail: "Пишемо сценарій", count: { done: 3, total: 10, label: "Слайдів" } }]]));
  expect(view.working.map(item => item.id).sort()).toEqual(["a", "f", "x"]);
  expect(view.ready.map(item => item.id).sort()).toEqual(["b", "v", "y"]);
  expect(view.attention.map(item => item.id).sort()).toEqual(["c", "w"]);
  expect(view.published).toBe(2);
  expect(view.working.find(item => item.id === "x")?.progress?.count?.done).toBe(3);
  expect(view.working.find(item => item.id === "f")?.progress).toMatchObject({ active: 0, count: { done: 0, total: 8 } });
  expect(view.working[0]!.subject).toBe("Математика");
  expect(view.ready.find(item => item.id === "y")?.href).toBe("/parent/studio/presentations/y");
});

it("marks a stopped lesson whose topic was made again as a duplicate (D-204)", () => {
  const view = studioDashboard([
    project("old", { state: "failed", title: "Дроби: додавання" }), project("new", { state: "ready", title: "Дроби — додавання" }), project("lone", { state: "paused", title: "Вулкани" }),
  ], [deck("d1", { state: "error", title: "Греція" }), deck("d2", { state: "ready", published: "true", title: "Греція" })], new Map([["m", "Математика"]]));
  expect(view.leftovers.map(item => item.id).sort()).toEqual(["d1", "old"]);
  expect(view.attention.map(item => item.id)).toEqual(["lone"]);
  expect(view.attention.find(item => item.id === "lone")?.duplicate).toBeUndefined();
});
it("D-210: a stopped card says why and whether the supervisor continues by itself", async () => {
  const { stopNote } = await import("./studio-dashboard");
  expect(stopNote({ code: "STUDIO-AI-FUNDS", error: "STUDIO-AI-FUNDS · етап plan: закінчились кошти в OpenAI (ChatGPT). Готові частини збережено." })).toBe("Закінчились кошти в OpenAI (ChatGPT). Готові частини збережено.");
  expect(stopNote({ code: "STUDIO-SOURCE-NO-PROGRESS", recoveries: "1" })).toContain("перезапустить підготовку автоматично");
  expect(stopNote({ code: "STUDIO-PLAN-COUNT", recoveries: 4 })).toContain("4 рази");
  expect(stopNote({ code: "STUDIO-BUDGET" })).toContain("місячний ліміт");
});

it("D-217: a course plan waiting for approval is in «ready», a parent-stopped deck says so", () => {
  const view = studioDashboard([project("p", { state: "plan_ready", lessonCount: 8 })], [deck("s", { state: "error", error: "Підготовку зупинено. Можна продовжити" })], new Map());
  expect(view.ready[0]).toMatchObject({ id: "p", status: "План готовий: переглянь, додай скріни й запусти" });
  expect(view.attention[0]!.note).toMatch(/Зупинено тобою/);
});

it("D-225: course modules the parent stopped show as one paused course card, not in «Потрібна твоя увага»", () => {
  const stopped = { state: "error", error: "Підготовку зупинено: виправляємо мову озвучки" };
  const links = new Map([["a", { projectId: "c", title: "Курс ChatGPT" }], ["b", { projectId: "c", title: "Курс ChatGPT" }], ["x", { projectId: "c", title: "Курс ChatGPT" }]]);
  const view = studioDashboard([], [deck("a", stopped), deck("b", stopped), deck("x", { state: "error", error: "Таймаут" }), deck("lone", stopped)], new Map(), new Map(), links);
  expect(view.paused).toHaveLength(1);
  expect(view.paused[0]).toMatchObject({ id: "c", kind: "course", title: "Курс ChatGPT", status: "2 модулі на паузі", href: "/parent/studio/c#modules" });
  // A real failure of a module and a stopped deck outside a course still need the parent.
  expect(view.attention.map(item => item.id).sort()).toEqual(["lone", "x"]);
});

it("D-241: lessons and course modules on YouTube are done; adult modules not yet there are one course card", () => {
  const ua = { projectId: "ua", title: "ChatGPT для початківців", adult: true };
  const en = { projectId: "en", title: "ChatGPT First Steps", adult: true };
  const links = new Map([["m1", ua], ["m2", ua], ["e1", en], ["e2", en], ["e3", en]]);
  const onTube = { state: "ready", youtube: "ready", youtubeVideo: "abc" };
  const view = studioDashboard([], [
    deck("m1", onTube), deck("m2", onTube), deck("e1", { state: "ready" }), deck("e2", { state: "ready" }), deck("e3", { state: "ready", youtube: "pending" }),
    deck("kid", { state: "ready", published: "true", youtube: "ready", youtubeVideo: "k" }), deck("new", { state: "ready" }),
  ], new Map(), new Map(), links);
  expect(view.ready.map(item => item.id).sort()).toEqual(["en", "new"]);
  expect(view.ready.find(item => item.id === "en")).toMatchObject({ kind: "course", status: "Готово 2 модулі: переглянь і виклади курс на YouTube", href: "/parent/studio/en" });
  expect(view.working.find(item => item.id === "e3")?.status).toBe("Викладається на YouTube");
  expect(view.onYouTube).toBe(3);
  expect(view.published).toBe(1);
});

it("shows only what cannot go on without the parent as needing attention", () => {
  const now = Date.parse("2026-12-12T12:00:00Z"), old = "2026-12-12T06:00:00Z";
  const view = studioDashboard([
    project("self", { state: "failed", code: "STUDIO-PROCESSING", recoveries: 1 }), project("money", { state: "failed", code: "STUDIO-AI-FUNDS", error: "" }),
    project("tired", { state: "failed", recoveries: 4 }), project("left", { state: "failed", updated_at: old }),
  ], [deck("again", { state: "error", error: "Таймаут" }), deck("quota", { state: "error", error: "Закінчились кошти" }), deck("stuck", { state: "error", error: "Таймаут", updated_at: old })],
  new Map(), new Map(), new Map(), now);
  expect(view.working.map(item => item.id).sort()).toEqual(["again", "self"]);
  expect(view.attention.map(item => item.id).sort()).toEqual(["left", "money", "quota", "stuck", "tired"]);
});
