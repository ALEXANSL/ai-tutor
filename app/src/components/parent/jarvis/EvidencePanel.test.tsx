// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a> }));
import { readMemory, type MemoryAccess, type MemoryRecord } from "@/server/jarvis/memory";
import { EvidencePanel, type EvidenceSource, type EvidenceView } from "./EvidencePanel";

// Synthetic data. It lives only in this test and is never imported by the app.
const scope = { familyId: "family", ownerId: "owner", projectId: "course", caseId: "case" };
const record = (itemId: string, changes: Partial<MemoryRecord> = {}): MemoryRecord => ({
  ...scope, roomId: "plan", fragmentId: "msg", sourceVersion: 3, itemId, revision: 1, kind: "decision",
  author: "owner", channel: "text", final: true, state: "current", at: "2026-12-20T22:30:00Z", text: `Текст ${itemId}`,
  ...(changes.kind === "approval" ? { approval: "pending" as const } : {}), ...changes,
});
const rows = [
  record("format", { text: "Курс із коротких уроків" }),
  record("script", { kind: "approval", author: "agent", revision: 2, text: "Погодити сценарій першого уроку" }),
];
const read = (list: MemoryRecord[], changes: Partial<MemoryAccess> = {}) => readMemory({
  ...scope, role: "parent", privateMode: false, grants: [{ roomId: "plan", fragmentId: "msg", sourceVersion: 3 }],
  revisions: new Map(list.map(r => [r.itemId, r.revision])),
  ownerRevisions: new Map(list.filter(r => r.author === "owner").map(r => [r.itemId, r.revision])), ...changes,
}, list);
const plan: EvidenceSource = { roomId: "plan", label: "План курсу", state: "current", href: "/parent/brainstorm/plan" };
const ready = (list = rows, sources = [plan], changes: Partial<MemoryAccess> = {}): EvidenceView =>
  ({ kind: "ready", memory: read(list, changes), sources });
const html = (view: EvidenceView) => renderToStaticMarkup(<EvidencePanel view={view} timeZone="Europe/Helsinki" />);

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const show = (view: EvidenceView) => act(async () => root.render(<EvidencePanel view={view} timeZone="Europe/Helsinki" />));
const click = (node: Element) => act(async () => { node.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
const card = (text: string) => [...host.querySelectorAll("li button")].find(b => b.textContent!.includes(text))!;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom may lack the modal methods; the panel only needs open, close and the close event.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("separates the approval queue from the evidence and offers no action on either", async () => {
  await show(ready());
  const [queue, evidence] = [...host.querySelectorAll("section")];
  expect(queue!.textContent).toContain("На погодження: 1");
  expect(queue!.textContent).toContain("Погодити сценарій першого уроку");
  expect(evidence!.textContent).toContain("Рішення й докази: 1");
  expect(evidence!.textContent).not.toContain("сценарій");
  expect(host.querySelectorAll("form, input, textarea, select")).toHaveLength(0);
  // Every button outside the dialog only opens a record.
  for (const b of host.querySelectorAll("button")) expect(b.getAttribute("aria-haspopup")).toBe("dialog");
});
it("opens the full record with its source and closes it", async () => {
  await show(ready());
  const dialog = host.querySelector("dialog")!;
  expect(dialog.open).toBe(false);
  await click(card("Погодити сценарій"));
  expect(dialog.open).toBe(true);
  for (const text of ["Запит на погодження", "ШІ-агент", "21 грудня 2026", "План курсу"]) expect(dialog.textContent).toContain(text);
  expect([...dialog.querySelectorAll("dd")].map(d => d.textContent)).toEqual(expect.arrayContaining(["2", "3"]));
  expect(dialog.querySelector("a")!.getAttribute("href")).toBe("/parent/brainstorm/plan");
  expect([...dialog.querySelectorAll("button")].map(b => b.getAttribute("aria-label"))).toEqual(["Закрити"]);
  await click(dialog.querySelector("button")!);
  expect(dialog.open).toBe(false);
  expect(dialog.textContent).toBe("");
});
it("closes an open record as soon as access to it is withdrawn", async () => {
  await show(ready());
  await click(card("Курс із коротких"));
  await show(ready(rows, [plan], { grants: [] }));
  expect(host.querySelector("dialog")!.open).toBe(false);
  expect(host.textContent).not.toContain("Курс із коротких");
});
it("shows nothing from another family, case or project", () => {
  for (const change of [{ familyId: "x" }, { caseId: "x" }, { projectId: "x" }, { ownerId: "x" }]) {
    const out = html(ready([record("secret", { ...change, text: "Чужий запис" })]));
    expect(out).not.toContain("Чужий запис");
    expect(out).toContain("На погодження: 0");
  }
});
it("never calls the queue empty when a source is unavailable, stale or in conflict", () => {
  const clean = "Немає запитів, які чекають на тебе.";
  expect(html(ready([]))).toContain(clean);
  const missing = html(ready([], [{ ...plan, state: "unavailable" }]));
  expect(missing).toContain("Недоступні джерела: План курсу");
  const stale = html(ready([], [{ ...plan, state: "stale", checkedAt: "2026-12-20T22:30:00Z" }]));
  expect(stale).toContain("План курсу (дані на 21 грудня 2026");
  const conflict = html(ready([record("script", { kind: "approval", author: "agent" }), record("script", { kind: "approval", author: "agent", text: "Інша версія" })]));
  expect(conflict).toContain("Записів із суперечливими версіями: 1");
  expect(conflict).not.toContain("Інша версія");
  const hidden = html(ready([record("script", { kind: "approval", author: "agent", at: "колись" })]));
  expect(hidden).toContain("Записів, які зараз не вдається показати: 1");
  for (const out of [missing, stale, conflict, hidden]) {
    expect(out).toContain("Показано не все");
    expect(out).not.toContain(clean);
  }
});
it("keeps private mode and a failed read apart from an empty case", () => {
  const closed = ready(rows, [plan], { privateMode: true });
  expect(html(closed)).toContain("Пам’ять у ній не використовується");
  const failures: EvidenceView[] = [{ kind: "failed" }, ready(rows, [plan], { role: "child" })];
  for (const view of failures) expect(html(view)).toContain("Не вдалося прочитати пам’ять");
  for (const view of [closed, ...failures]) expect(html(view)).not.toContain("На погодження");
});
it("moves an answered request out of the queue and shows its status", async () => {
  await show(ready([record("script", { kind: "approval", approval: "returned", text: "Скоротити сценарій" })]));
  const [queue, evidence] = [...host.querySelectorAll("section")];
  expect(queue!.textContent).toContain("На погодження: 0");
  expect(evidence!.textContent).toContain("Повернуто на доопрацювання");
  await click(card("Скоротити"));
  expect(host.querySelector("dialog")!.textContent).toContain("СтанПовернуто на доопрацювання");
});
it("links only to addresses inside the cabinet and escapes record text", async () => {
  for (const href of ["javascript:alert(1)", "https://example.com/parent/", "//example.com", undefined]) {
    await show(ready(rows, [{ ...plan, href }]));
    await click(card("Курс із коротких"));
    expect(host.querySelector("dialog a")).toBeNull();
    await click(host.querySelector("dialog button")!);
  }
  expect(html(ready([record("x", { text: "<img src=x onerror=alert(1)>" })]))).not.toContain("<img");
});
