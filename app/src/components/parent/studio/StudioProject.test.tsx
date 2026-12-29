// @vitest-environment jsdom
import { studioParentView } from "@/lib/studio-parent-view";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { studioProjectFixture, studioPlanFixture, studioLessonFixture, studioVisualFixture } from "@/server/studio/__fixtures__/project";
import type { StudioProject as Project, StudioActivity } from "@/lib/studio";
const f = vi.hoisted(() => ({ command: vi.fn(), poll: vi.fn(), pause: vi.fn(), access: vi.fn(), save: vi.fn(), note: vi.fn() }));
vi.mock("next/navigation", () => { const router = { refresh: vi.fn() }; return { useRouter: () => router }; });
vi.mock("@/app/actions/studio", () => ({ commandStudioAction: f.command, pollStudioAction: f.poll, pauseStudioAction: f.pause, withdrawStudioAction: vi.fn(), setStudioAccessAction: f.access, saveStudioLessonAction: f.save, addPlanNoteAction: f.note }));
vi.mock("./StudioPreview", () => ({ StudioPreview: () => <p>Попередній матеріал уроку</p> }));
import { StudioProject } from "./StudioProject";
const id = "11111111-1111-4111-8111-111111111111";
const unit = { content: studioLessonFixture, visuals: [studioVisualFixture], review: { verdict: "revise" as const, issues: ["Уточни приклад"], summary: "Потрібні виправлення" } };
function project(changes: Partial<Project> = {}) { return studioProjectFixture({ state: "needs_changes", reviewAutomationStopped: true, phase: "review", plan: studioPlanFixture, units: [unit], ...changes }); }
function observed(p: Project, queue: StudioActivity["queue"] = "running") { return { status: "ok", project: p, activity: { queue, checkedAt: "2026-11-11T14:00:00Z" } }; }
let root: Root, container: HTMLDivElement;
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(() => {}); HTMLElement.prototype.scrollIntoView = vi.fn(); container = document.createElement("div"); document.body.append(container); root = createRoot(container); f.command.mockResolvedValue({ status: "ok" }); });
afterEach(() => { act(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function render(p = project()) { act(() => root.render(<StudioProject id={id} initial={p} />)); }
function button(text: string) { const b = [...container.querySelectorAll("button")].find(node => node.textContent === text); if (!b) throw new Error(`Missing ${text}`); return b; }
async function click(text: string) { await act(async () => { button(text).click(); }); }
it("acknowledges a revision immediately, disables repeat clicks and shows the running author without copying review", async () => {
  let accept!: (value: unknown) => void; f.command.mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }));
  f.poll.mockResolvedValue(observed(project({ state: "generating", phase: "author", revision: 1, activeCall: true })));
  render(); expect(container.textContent).toContain("копіювати рецензію не потрібно"); expect(container.textContent).not.toContain("Опублікувати для дитини");
  await click("Виправити зауваження рецензента"); expect(container.textContent).toContain("Запускаємо доопрацювання уроку…"); expect(container.querySelector(".animate-spin")).not.toBeNull(); expect(button("Виправити зауваження рецензента").disabled).toBe(true); expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
  await act(async () => { accept({ status: "ok" }); });
  expect(f.command).toHaveBeenCalledTimes(1); expect(f.command.mock.calls[0]![0]).toMatchObject({ command: "revise", feedback: "", lessonIndex: 0 });
  expect(container.textContent).toContain("Доопрацювання запущено"); expect(container.textContent).toContain("Запит надіслано"); expect(container.textContent).toContain("попередня версія, готуємо оновлення");
});
it("distinguishes queued work and advances the stage on refresh without fabricated percentages", async () => {
  f.poll.mockResolvedValueOnce(observed(project({ state: "generating", phase: "author", revision: 1 }), "queued"));
  render(project({ state: "generating", phase: "author", revision: 1 })); await act(async () => {});
  expect(container.textContent).toContain("Завдання в черзі"); expect(container.textContent).not.toContain("Запит надіслано");
  f.poll.mockResolvedValueOnce(observed(project({ state: "generating", phase: "design", revision: 2, activeCall: true })));
  await click("Оновити стан"); expect(container.querySelector('[aria-current="step"]')!.textContent).toContain("Схеми"); expect(container.textContent).toContain("Стан перевірено"); expect(container.querySelector('[role="progressbar"]')).toBeNull();
});
it("makes publication visible above the lesson and links a new published course to Courses", async () => {
  const p = project({ state: "ready", units: [{ ...unit, review: { verdict: "pass", issues: [], summary: "Готово" } }] });
  f.poll.mockResolvedValue(observed({ ...p, state: "published", revision: 1, publication: { subjectId: id, packageId: id, lessons: [{ id, topicId: id, title: "Урок" }] } }, "none"));
  render(p); expect(container.textContent).toContain("блоці «Курси»"); await click("Опублікувати для дитини");
  expect(container.textContent).toContain("Матеріал опубліковано"); expect(container.querySelector(`a[href="/parent/courses/${id}"]`)).not.toBeNull();
});
it("shows loss of status connection instead of pretending the current state is confirmed", async () => {
  f.poll.mockRejectedValueOnce(new Error("offline")); render(project({ state: "generating", phase: "review", revision: 4, activeCall: true })); await act(async () => {});
  expect(container.textContent).toContain("Зв’язок зі сторінкою перервано");
  f.poll.mockResolvedValue(observed(project({ state: "needs_changes", revision: 5 }))); await click("Оновити стан"); expect(button("Виправити зауваження рецензента")).not.toBeNull(); expect(container.textContent).not.toContain("Зв’язок зі сторінкою перервано");
});
it("keeps a newer result when a previous poll finishes late", async () => {
  let stale!: (value: unknown) => void; f.poll.mockImplementationOnce(() => new Promise(resolve => { stale = resolve; })); render(project({ state: "generating", phase: "author", revision: 2 }));
  f.poll.mockResolvedValueOnce(observed(project({ state: "ready", revision: 5 }))); await click("Оновити стан");
  await act(async () => { stale(observed(project({ state: "generating", phase: "design", revision: 3 }))); });
  expect(button("Опублікувати для дитини")).not.toBeNull(); expect(container.querySelector(".animate-spin")).toBeNull();
});

it("allows a parent to describe corrections after publication and clearly keeps the child version until republish", async () => {
  const published = project({ state: "published", units: [{ ...unit, review: { verdict: "pass", issues: [], summary: "Пройдено" } }], publication: { subjectId: "subject", packageId: "package", lessons: [] } });
  f.poll.mockResolvedValue(observed({ ...published, state: "generating", phase: "author", publicationRevision: true, revision: 1 }));
  render(published);
  expect(button("Редагувати матеріал")).toBeTruthy();
  expect(container.querySelector("#studio-revision")).not.toBeNull();
  expect(button("Допрацювати урок 1").disabled).toBe(true);
  const field = container.querySelector("#studio-revision textarea")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Зроби таблицю зрозумілою"); field.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(button("Допрацювати урок 1").disabled).toBe(false);
  await click("Допрацювати урок 1");
  expect(f.command.mock.calls[0]![0]).toMatchObject({ command: "revise", feedback: "Зроби таблицю зрозумілою" });
  expect(container.textContent).toContain("дитина бачить чинну версію");
});

it("puts editing and restore tools before the read-only preview on a withdrawn project", async () => {
  render(project({ state: "withdrawn", publication: { subjectId: "subject", packageId: "package", lessons: [] } }));
  expect(button("Увімкнути для дитини")).toBeTruthy(); expect(button("Покращити з ШІ")).toBeTruthy();
  const tools = container.querySelector('[aria-label="Керування матеріалом"]')!;
  expect(tools.compareDocumentPosition([...container.querySelectorAll("p")].find(node => node.textContent === "Попередній матеріал уроку")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await click("Редагувати матеріал"); expect(container.textContent).toContain("Редактор уроку 1"); expect(container.querySelector('textarea[required]')).not.toBeNull();
  const editor = [...container.querySelectorAll("h2")].find(node => node.textContent === "Редактор уроку 1")!;
  const dialogue = container.querySelector("#studio-revision")!;
  expect(editor.compareDocumentPosition(dialogue) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("loads the complete eighteenth lesson before opening its editor in a long course", async () => {
  const full = project({ state: "ready", request: { ...project().request, lessonCount: 24 }, units: Array.from({ length: 24 }, (_, i) => ({ ...unit, content: { ...studioLessonFixture, title: `Урок ${i+1}` } })) });
  f.poll.mockImplementation(async (_id, index) => observed(studioParentView(full, index)));
  render(studioParentView(full, 0));
  const select = container.querySelector<HTMLSelectElement>('select[aria-label="Урок для виправлення"]')!;
  await act(async () => { select.value = "17"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(f.poll).toHaveBeenCalledWith(id, 17);
  await click("Редагувати матеріал");
  expect(container.textContent).toContain("Редактор уроку 18"); expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Текст для читання блоку 1"]')!.value).toBe(studioLessonFixture.blocks[0]!.text);
});

it("offers explicit reviewer-only recovery for a saved failed lesson and shows available budget",async()=>{
 const p=project({state:"failed",phase:"author",error:"STUDIO-CAP",spentUsd:1.512,heldUsd:1.057});
 f.poll.mockResolvedValue(observed({...p,state:"generating",phase:"review",reviewOnly:true,revision:1}));
 render(p);expect(container.textContent).toContain("$0.431");expect(container.textContent).toContain("Автор і дизайнер не переписують матеріал");
 await click("Перевірити готовий урок повторно");expect(f.command.mock.calls[0]![0]).toMatchObject({command:"review",lessonIndex:0,budgetUsd:3});
 expect(container.textContent).toContain("рецензент перевіряє урок");
});
it("does not offer re-review without saved content or during interrupted publication",()=>{
 render(project({state:"failed",units:[]}));expect(container.textContent).not.toContain("Перевірити готовий урок повторно");
 act(()=>root.unmount());root=createRoot(container);render(project({state:"failed",phase:"publish"}));expect(container.textContent).not.toContain("Перевірити готовий урок повторно");
});

it("separates saved-response verification from explicit paid regeneration and removes stale success notices on failure",async()=>{
 const p=project({state:"failed",phase:"analyze",savedModelResult:true,canRegenerate:true,error:"STUDIO-SCHEMA",failureDiagnostic:{phase:"analyze",code:"STUDIO-SCHEMA",paths:["summary"],category:"content",at:"2026-11-18T12:00:00Z"}});
 f.poll.mockResolvedValue(observed({...p,revision:1},"none"));render(p);expect(button("Згенерувати нову відповідь")).toBeTruthy();expect(button("Скопіювати діагностику")).toBeTruthy();expect(container.textContent).toContain("без нового виклику ШІ");await click("Перевірити збережену відповідь");expect(f.command.mock.calls[0]![0].command).toBe("retry");expect(container.textContent).not.toContain("Запит прийнято.");await click("Згенерувати нову відповідь");expect(f.command.mock.calls[1]![0].command).toBe("regenerate");
});

it("makes unknown-response verification distinct from an explicit paid restart",async()=>{
 const p=project({state:"failed",phase:"lesson_sources",canRestart:true,error:"STUDIO-AI-TIMEOUT",failureDiagnostic:{phase:"lesson_sources",code:"STUDIO-AI-TIMEOUT",provider:"openai",category:"processing",paths:[],at:"2026-11-18T12:00:00Z"}});
 f.poll.mockResolvedValue(observed(p,"none"));render(p);expect(container.textContent).toContain("попередній невизначений резерв збережеться");expect(container.textContent).not.toContain("Перевірити готовий урок повторно");await click("Перевірити отримання відповіді");expect(f.command.mock.calls[0]![0].command).toBe("retry");await click("Повторити запит ШІ (платно)");expect(f.command.mock.calls[1]![0].command).toBe("restart");
});
it("opens a ready presentation project, which has no text lessons to illustrate", () => {
  render(project({ state: "ready", units: [], request: { ...studioProjectFixture().request, output: "presentation" } }));
  expect(container.textContent).toContain("Презентації передано в чергу");
});

const courseProject = (changes: Partial<Project> = {}) => {
  const base = project({ state: "plan_ready", phase: "plan", units: [], ...changes });
  return { ...base, request: { ...base.request, mode: "course" as const, lessonCount: 5 } };
};
const openReview = [{ round: 5, verdict: "fix" as const, scores: { request: 4, rules: 4, facts: 3, craft: 4 }, report: "Є зауваження.", issues: 1, model: "m",
  forAlex: [{ where: "Модуль 3", severity: "major" as const, rule: "r", problem: "немає ціни домену", fix: "додати ціну й дату", source: "" }] }];
async function write(label: string, text: string) {
  const field = container.querySelector(`[aria-label="${label}"] textarea`)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, text); field.dispatchEvent(new Event("input", { bubbles: true })); });
}
it("offers rework, not approval, while the plan has open remarks (D-264)", async () => {
  f.command.mockResolvedValue({ status: "ok" }); f.poll.mockResolvedValue(observed(courseProject({ state: "planning", revision: 1, planReview: openReview })));
  render(courseProject({ planReview: openReview }));
  expect(container.textContent).toContain("План ще не готовий"); expect(container.textContent).toContain("додати ціну й дату");
  expect(container.querySelector("details form")).not.toBeNull();
  await click("Доопрацювати план");
  expect(f.command.mock.calls[0]![0]).toMatchObject({ command: "revise_plan", feedback: "" });
});
it("needs the parent's words to rework a clean plan, and sends them (D-264)", async () => {
  f.command.mockResolvedValue({ status: "ok" }); f.poll.mockResolvedValue(observed(courseProject({ state: "planning", revision: 1 })));
  render(courseProject({ planReview: [{ ...openReview[0]!, verdict: "pass", forAlex: [] }] }));
  expect(button("Доопрацювати план").disabled).toBe(true);
  await write("Зауваження до плану", "Почни з готового сайту"); await click("Доопрацювати план");
  expect(f.command.mock.calls[0]![0]).toMatchObject({ command: "revise_plan", feedback: "Почни з готового сайту" });
});
it("hands a remark to the team while the plan is being prepared (D-264)", async () => {
  const working = courseProject({ state: "planning" });
  f.note.mockResolvedValue({ status: "ok" }); f.poll.mockResolvedValue(observed(working));
  render(working); await act(async () => {});
  await write("Зауваження до плану", "Більше прикладів"); await click("Передати команді");
  expect(f.note).toHaveBeenCalledWith({ id, text: "Більше прикладів" });
  expect(container.textContent).toContain("Зауваження передано"); expect(f.command).not.toHaveBeenCalled();
});
