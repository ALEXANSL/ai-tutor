// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ record: vi.fn(), withdraw: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));
vi.mock("@/app/actions/brainstorm", () => ({ recordDecisionAction: m.record, withdrawDecisionAction: m.withdraw }));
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
  m.record.mockReset().mockResolvedValue({ status: "ok" }); m.withdraw.mockReset().mockResolvedValue({ status: "ok" }); m.refresh.mockReset();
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
