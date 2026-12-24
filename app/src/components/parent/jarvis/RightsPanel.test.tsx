import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/actions/jarvis-handoff", () => ({ grantAction: vi.fn() }));
import { tryRule, type PastCase } from "@/lib/grant-trial";
import { RightsPanel } from "./RightsPanel";

const base = { sessionId: "s", timeZone: "Europe/Helsinki", offer: [], trials: [] };
const grant = { at: "2026-12-24T10:00:00.000Z", mode: "digest" as const, owners: ["codex" as const], max: 5, until: "2027-01-23T10:00:00.000Z", used: ["a"] };
const past = (n: number, o: Partial<PastCase> = {}): PastCase => ({ owner: "codex", roomId: "r", task: `T${n}`, title: "Крок", at: `2026-12-${10 + n}T10:00:00.000Z`, rule: true, returned: false, late: false, ...o });
const now = new Date("2026-12-24T10:00:00.000Z");
it("says that everything is asked until a right is given", () => {
  const html = renderToStaticMarkup(<RightsPanel {...base} />);
  expect(html).toContain("щоразу питає");
  expect(html).not.toMatch(/Відкликати|пропонує|минулих роботах/);
});
it("shows the limits of a given right and always lets it be taken back", () => {
  for (const state of ["active", "paused", "expired", "spent"] as const) {
    const html = renderToStaticMarkup(<RightsPanel {...base} grant={grant} state={state} />);
    for (const text of ["1 з 5", "23 січня 2027", "Codex", "Відкликати"]) expect(html).toContain(text);
    expect(html.includes("Призупинити")).toBe(state === "active");
  }
});
it("proposes a right with its limits, three answers and the past cases behind it", () => {
  const trial = tryRule([1, 2, 3, 4, 5].map(n => past(n)).concat(past(6, { rule: false, returned: true, remark: "Немає тесту" })), "codex", now)!;
  const html = renderToStaticMarkup(<RightsPanel {...base} offer={["codex"]} trials={[trial]} />);
  for (const text of ["Джарвіс пропонує", "не більше 5 завдань", "Дозволити в цих межах", "Змінити умови", "Залишити як є", "Перевірено робіт: 6", "щонайбільше: 5", "Немає тесту", "нічого не приймає"]) expect(html).toContain(text);
});
it("shows the rule's mistakes and says when the past could not be read", () => {
  const trial = tryRule([past(1, { returned: true, remark: "Зламано меню" })], "codex", now)!;
  const html = renderToStaticMarkup(<RightsPanel {...base} trials={[trial]} />);
  expect(html).toContain("Зламано меню");
  expect(html).toContain("не пропонує");
  expect(html).not.toContain("Залишити як є");
  expect(renderToStaticMarkup(<RightsPanel {...base} trials={null} />)).toContain("Не вдалося прочитати минулі роботи");
});
