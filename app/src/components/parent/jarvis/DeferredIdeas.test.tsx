// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ add: vi.fn(), update: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock("@/app/actions/brainstorm", () => ({ addIdeaAction: m.add, updateIdeaAction: m.update }));
import { DeferredIdeas } from "./DeferredIdeas";

let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
const click = (text: string) => act(async () => { [...host.querySelectorAll("button")].find(b => b.textContent === text)!.click(); });
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  m.add.mockReset().mockResolvedValue({ status: "ok" }); m.update.mockReset().mockResolvedValue({ status: "ok" }); m.refresh.mockReset();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(<DeferredIdeas sessionId="room" today="2026-12-24" ideas={[{ id: "i", text: "Ідея", due: "2026-12-20", at: "2026-12-10T10:00:00Z" }]} />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("moves an overdue idea a week from today, or closes it", async () => {
  expect(host.textContent).toContain("Час повернутися");
  await click("Ще на тиждень");
  expect(m.update).toHaveBeenLastCalledWith("room", "i", "2026-12-31");
  await click("Закрити");
  expect(m.update).toHaveBeenLastCalledWith("room", "i");
});
it("keeps the text and the same request id when the answer is lost", async () => {
  m.add.mockRejectedValueOnce(new Error("network"));
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Нічний режим");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const submit = () => act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await submit();
  expect(host.querySelector("[role=alert]")!.textContent).toContain("Зв’язок перервався");
  expect(input.value).toBe("Нічний режим");
  await submit();
  expect(m.add.mock.calls[1]).toEqual(m.add.mock.calls[0]);
  expect(m.add).toHaveBeenLastCalledWith("room", expect.objectContaining({ text: "Нічний режим", due: "2026-12-31" }));
  expect(input.value).toBe("");
});
