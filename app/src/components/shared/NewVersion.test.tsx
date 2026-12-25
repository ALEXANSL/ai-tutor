// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ path: "/parent", live: "new" as string | null, reload: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => m.path }));
import { NewVersion } from "./NewVersion";

let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
const open = (path: string, loaded: string | null = "old") => act(async () => { m.path = path; root.render(<NewVersion key="one" loaded={loaded} />); });
const comeBack = () => act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ deployment: m.live })));
  vi.stubGlobal("location", { reload: m.reload });
  m.live = "new"; m.reload.mockReset(); sessionStorage.clear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

it("moves an app that stayed open to the new release, once", async () => {
  m.live = "old";
  await open("/parent");
  expect(m.reload).not.toHaveBeenCalled();
  m.live = "new";
  await comeBack();
  expect(m.reload).toHaveBeenCalledTimes(1);
  await comeBack();
  expect(m.reload).toHaveBeenCalledTimes(1);
});
it("never interrupts a lesson or a game, and catches up on the next calm page", async () => {
  await open("/trainer/multiplication");
  await open("/lesson/1");
  await comeBack();
  expect(m.reload).not.toHaveBeenCalled();
  await open("/today");
  expect(m.reload).toHaveBeenCalledTimes(1);
});
it("keeps what has been entered or dictated", async () => {
  m.live = "old";
  await open("/parent");
  m.live = "new";
  const text = document.body.appendChild(document.createElement("textarea"));
  text.value = "Продиктоване завдання";
  await comeBack();
  text.value = "";
  const file = document.body.appendChild(document.createElement("input"));
  file.dispatchEvent(new Event("change", { bubbles: true }));
  await comeBack();
  expect(m.reload).not.toHaveBeenCalled();
});
it("stays put without an answer or outside the hosting", async () => {
  m.live = null;
  await open("/parent");
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
  await comeBack();
  await act(async () => root.render(<NewVersion key="local" loaded={null} />));
  expect(m.reload).not.toHaveBeenCalled();
});
