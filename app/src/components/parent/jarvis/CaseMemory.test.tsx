// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ record: vi.fn(), withdraw: vi.fn(), answer: vi.fn(), correct: vi.fn(), forget: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));
vi.mock("@/app/actions/brainstorm", () => ({ recordDecisionAction: m.record, withdrawDecisionAction: m.withdraw, answerPlanAction: m.answer, correctDecisionAction: m.correct, forgetAction: m.forget }));
import type { Evidence, EvidenceView } from "./EvidencePanel";
import { CaseMemory } from "./CaseMemory";

const room = "room-1", earlier = "room-0";
const item = (itemId: string, changes: Partial<Evidence>): Evidence => ({
  itemId, revision: 1, kind: "proposal", author: "agent", at: "2026-12-20T10:00:00Z", text: itemId, roomId: room, fragmentId: "f", sourceVersion: 1, approval: null, ...changes,
});
const view: EvidenceView = { kind: "ready", sources: [], memory: { status: "ready", approvals: [], conflicts: [], unavailable: 0, items: [
  item(`${room}-1-verdict-01`, { text: "Порада тут" }),
  item(`${earlier}-1-verdict-01`, { text: "Порада раніше", roomId: earlier }),
  item(`${earlier}-decision-d1`, { text: "Моє рішення", kind: "decision", author: "owner", roomId: earlier }),
] } };
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
const button = (text: string) => [...host.querySelectorAll("button")].find(b => b.textContent!.includes(text));
const click = (b?: Element) => act(async () => { b!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
const type = (text: string) => act(async () => {
  const area = host.querySelector("textarea")!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, text);
  area.dispatchEvent(new Event("input", { bubbles: true }));
});
const submit = () => act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
  m.record.mockReset().mockResolvedValue({ status: "ok" }); m.answer.mockReset().mockResolvedValue({ status: "ok" }); m.withdraw.mockReset().mockResolvedValue({ status: "ok" }); m.refresh.mockReset();
  m.correct.mockReset().mockResolvedValue({ status: "ok" }); m.forget.mockReset().mockResolvedValue({ status: "ok" });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<CaseMemory sessionId={room} view={view} timeZone="Europe/Helsinki" />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("keeps the text and the same request id when the answer is lost", async () => {
  m.record.mockRejectedValueOnce(new Error("network"));
  await type("Без реклами");
  await submit();
  expect(host.querySelector("[role=alert]")!.textContent).toContain("Зв’язок перервався");
  expect(host.querySelector("textarea")!.value).toBe("Без реклами");
  await submit();
  expect(m.record.mock.calls[0]).toEqual(m.record.mock.calls[1]);
  expect(host.querySelector("textarea")!.value).toBe("");
  expect(m.refresh).toHaveBeenCalledTimes(1);
});
it("accepts advice of this discussion only", async () => {
  await click(button("Порада раніше"));
  expect(button("Прийняти як моє рішення")).toBeUndefined();
  await click(button("✕"));
  await click(button("Порада тут"));
  await click(button("Прийняти як моє рішення"));
  expect(m.record).toHaveBeenCalledWith(room, expect.objectContaining({ text: "Порада тут", from: `${room}-1-verdict-01` }));
});
it("cancels a decision in the discussion where it was recorded", async () => {
  await click(button("Моє рішення"));
  await click(button("Скасувати рішення"));
  expect(m.withdraw).toHaveBeenCalledWith(earlier, "d1");
});
it("offers no form when the memory could not be read", async () => {
  await act(async () => root.render(<CaseMemory sessionId={room} view={{ kind: "failed" }} timeZone="Europe/Helsinki" />));
  expect(host.querySelector("form")).toBeNull();
});

const planAt = "2026-12-20T09:00:00.000Z", planFragment = `plan-${Date.parse(planAt)}`;
const withPlan = (changes: Partial<Evidence> = {}): EvidenceView => {
  const plan = item(`${earlier}-${planFragment}`, { text: "План розробки", kind: "approval", approval: "pending", roomId: earlier, fragmentId: planFragment, ...changes });
  return { kind: "ready", sources: [], memory: { status: "ready", items: [plan], approvals: [plan], conflicts: [], unavailable: 0 } };
};
const showPlan = async (changes?: Partial<Evidence>) => {
  await act(async () => root.render(<CaseMemory sessionId={room} view={withPlan(changes)} timeZone="Europe/Helsinki" />));
  await click(button("План розробки"));
};
const typeRemark = (text: string) => act(async () => {
  const area = host.querySelector("dialog textarea")!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, text);
  area.dispatchEvent(new Event("input", { bubbles: true }));
});
const submitRemark = () => act(async () => { host.querySelector("dialog form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });

it("approves exactly the plan version on the screen, in the discussion it belongs to", async () => {
  await showPlan();
  await click(button("Погодити"));
  expect(m.answer).toHaveBeenCalledWith(earlier, { plan: planAt, seen: "pending", status: "approved" });
  expect(host.querySelector("dialog")!.open).toBe(false);
  expect(m.refresh).toHaveBeenCalledTimes(1);
});
it("keeps the remark on the screen when the answer is lost", async () => {
  m.answer.mockRejectedValueOnce(new Error("network"));
  await showPlan();
  expect((button("Повернути із зауваженням") as HTMLButtonElement).disabled).toBe(true);
  await typeRemark("Менше задач");
  await submitRemark();
  expect(host.querySelector("dialog [role=alert]")!.textContent).toContain("Зв’язок перервався");
  expect(host.querySelector<HTMLTextAreaElement>("dialog textarea")!.value).toBe("Менше задач");
  await submitRemark();
  expect(m.answer).toHaveBeenLastCalledWith(earlier, { plan: planAt, seen: "pending", status: "returned", remark: "Менше задач" });
});
it("reads the page again when another device answered first", async () => {
  m.answer.mockResolvedValue({ status: "error", message: "На цей план уже є відповідь: «Погоджено».", stale: true });
  await showPlan();
  await click(button("Відкласти"));
  expect(host.textContent).toContain("уже є відповідь");
  expect(m.refresh).toHaveBeenCalledTimes(1);
});
it("lets him change his answer, but not answer an earlier version", async () => {
  await showPlan({ approval: "approved", author: "owner", revision: 2 });
  expect(button("Погодити")).toBeUndefined();
  await click(button("Відкласти"));
  expect(m.answer).toHaveBeenCalledWith(earlier, { plan: planAt, seen: "approved", status: "deferred" });
  await showPlan({ approval: "returned", author: "owner", revision: 2, fragmentId: `earlier-${planFragment}` });
  expect(host.querySelector("dialog form")).toBeNull();
});
it("corrects a decision against the version on the screen and keeps the text after a failure", async () => {
  await click(button("Моє рішення"));
  expect(button("Зберегти виправлення")!.disabled).toBe(true);
  const area = () => host.querySelector<HTMLTextAreaElement>("dialog textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area(), "Нове рішення");
    area().dispatchEvent(new Event("input", { bubbles: true }));
  });
  m.correct.mockRejectedValueOnce(new Error("network"));
  const send = () => act(async () => { area().form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await send();
  expect(host.querySelector("dialog [role=alert]")!.textContent).toContain("Зв’язок перервався");
  expect(area().value).toBe("Нове рішення");
  await send();
  expect(m.correct).toHaveBeenLastCalledWith(earlier, { id: "d1", text: "Нове рішення", seen: 1 });
  expect(host.querySelector("dialog")!.open).toBe(false);
});
it("forgets only after a second, explained step", async () => {
  await click(button("Порада раніше"));
  await click(button("Забути"));
  expect(m.forget).not.toHaveBeenCalled();
  expect(host.querySelector("[role=group]")!.textContent).toContain("видали обговорення");
  await click(button("Так, забути"));
  expect(m.forget).toHaveBeenCalledWith(earlier, { text: "Порада раніше" });
  await click(button("Моє рішення"));
  await click(button("Забути"));
  await click(button("Так, забути"));
  expect(m.forget).toHaveBeenLastCalledWith(earlier, { decision: "d1" });
});
