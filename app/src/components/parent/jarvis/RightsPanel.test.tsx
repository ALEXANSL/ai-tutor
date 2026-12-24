import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/actions/jarvis-handoff", () => ({ grantAction: vi.fn() }));
import { RightsPanel } from "./RightsPanel";

const grant = { at: "2026-12-24T10:00:00.000Z", mode: "digest" as const, owners: ["codex" as const], max: 5, until: "2027-01-23T10:00:00.000Z", used: ["a"] };
it("says that everything is asked until a right is given", () => {
  const html = renderToStaticMarkup(<RightsPanel sessionId="s" timeZone="Europe/Helsinki" />);
  expect(html).toContain("щоразу питає");
  expect(html).not.toContain("Відкликати");
});
it("shows the limits of a given right and always lets it be taken back", () => {
  for (const state of ["active", "paused", "expired", "spent"] as const) {
    const html = renderToStaticMarkup(<RightsPanel sessionId="s" timeZone="Europe/Helsinki" grant={grant} state={state} />);
    for (const text of ["1 з 5", "23 січня 2027", "Codex", "Відкликати"]) expect(html).toContain(text);
    expect(html.includes("Призупинити")).toBe(state === "active");
  }
});
