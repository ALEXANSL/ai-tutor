import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/app/actions/studio-attention", () => ({ attentionItemAction: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
import { StudioDashboardView } from "./StudioDashboardView";

it("offers restart and delete only on cards that need attention (D-204)", () => {
  const item = { id: "a", kind: "lesson" as const, title: "Дроби", subject: "Математика", href: "/parent/studio/a", status: "Збій", updatedAt: "2026-12-16T10:00:00Z" };
  const html = renderToStaticMarkup(<StudioDashboardView dashboard={{ attention: [{ ...item, duplicate: true }], working: [], ready: [{ ...item, id: "b" }],
    leftovers: [], paused: [{ ...item, id: "c", kind: "course" as const, title: "Курс ChatGPT", status: "14 модулів на паузі" }], published: 0, onYouTube: 0 }} queue={null} budget={null} />);
  expect(html.match(/↻ Перезапустити/g)).toHaveLength(1);
  expect(html.match(/Видалити<\/button>/g)).toHaveLength(1);
  expect(html).toContain("Уже є інша версія цього уроку");
  // D-225: a paused course is one card with no restart/delete buttons.
  expect(html).toContain("На паузі");
  expect(html).toContain("14 модулів на паузі");
});
