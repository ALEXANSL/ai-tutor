import { DECK_TEAM_STAGE, nextTeamRole } from "./deck-team";
import type { NarratedDeck } from "./narrated-deck";

export interface DeckProgressView {
  steps: string[];
  active: number;
  detail: string;
  count?: { done: number; total: number; label: string };
}

const count = (done: number, total: number, label: string) =>
  total > 0 ? { done: Math.min(done, total), total, label } : undefined;

export function deckProgressView(deck: NarratedDeck): DeckProgressView {
  const { generated, slides } = deck;
  const steps = generated
    ? ["План уроку", "Сценарій", "Дизайн і рецензія", "Ілюстрації й слайди", "Озвучення", "Відео"]
    : ["Підготовка слайдів", "Озвучення", "Відео"];
  const stage = (active: number, detail: string, progress?: DeckProgressView["count"]): DeckProgressView =>
    ({ steps, active, detail, count: progress });

  if (generated?.layoutOnly) return stage(3, "Перевіряємо текстові поля та оновлюємо файли презентації.");

  if (deck.state === "ready") {
    const rendered = deck.video?.rendered ?? 0;
    return stage(steps.length - 1, rendered >= slides.length ? "З’єднуємо збережені частини й готуємо MP4 до завантаження." : "Збираємо слайди й озвучення у відео MP4.",
      count(rendered, slides.length, "Слайдів зібрано у відео"));
  }

  if (generated && !generated.plan) {
    const { team } = generated;
    const role = nextTeamRole(team) ?? "review";
    const active = role === "analyst" || role === "council" ? 0 : role === "teacher" ? 1 : 2;
    const written = team?.scriptParts?.reduce((sum, part) => sum + part.length, 0) ?? 0;
    const edited = team?.editedParts?.reduce((sum, part) => sum + part.length, 0) ?? 0;
    const progress = role === "teacher" ? count(written, team?.brief?.slidePlan?.length ?? 0, "Слайдів зі збереженим сценарієм")
      : role === "editor" ? count(edited, team?.draft?.slides.length ?? 0, "Слайдів після редагування")
        : undefined;
    return stage(active, DECK_TEAM_STAGE[role], progress);
  }

  const gate = deck.gate;
  if (generated?.plan && !slides.length && gate?.status === "check" && !gate.scope?.length && !gate.facts?.done && !(generated.team?.single && !gate.repair)) return stage(2, gate.facts?.open?.length ? `Шукаємо джерела для ${gate.facts.open.length} тверджень уроку.` : "Звіряємо кожен факт уроку з підручником і джерелами.");
  if (generated?.plan && !slides.length && gate?.status === "check") return stage(2, gate.scope?.length ? `Рецензент перевіряє виправлені слайди: ${gate.scope.length}.` : "Рецензент перевіряє весь урок: текст, дошку, схеми й малюнки.");
  if (generated?.plan && !slides.length && gate?.status === "fix") return stage(2, `Редактор виправляє зауваження рецензента: лишилося слайдів ${gate.todo?.length ?? 0}.`);
  if (generated?.plan && !generated.pptxReady && !slides.length) {
    const planned = generated.plan.slides;
    const prepared = planned.filter(slide => slide.visual).length;
    const look = planned.filter(slide => slide.visual?.kind === "ai" || slide.visual?.kind === "photo" || (!!gate && slide.visual?.kind === "diagram" && !!slide.visual.path));
    if (prepared < planned.length) return stage(3, "Готуємо оформлення й ілюстрації для слайдів.", count(prepared, planned.length, "Слайдів із підготовленим оформленням"));
    const checked = look.filter(slide => slide.looked).length;
    if (checked < look.length) return stage(3, "Звіряємо зображення з текстом диктора.", count(checked, look.length, "Зображень перевірено"));
    if (gate?.status === "pictures") return stage(3, "Рецензент перевіряє готові картинки.");
    return stage(3, "Збираємо оформлені слайди в PowerPoint.");
  }

  const check = generated?.pptxReady && !slides.length ? generated.slideCheck : undefined;
  if (check && !check.done) return stage(3, "Перевіряємо готові слайди: чи вміщується текст і чи все добре видно.", check.pages ? count(check.next, check.pages, "Слайдів перевірено") : undefined);
  if (!slides.length) return stage(steps.length - 3, "Готуємо слайди для перегляду.");

  const done = slides.filter(slide => slide.ready).length;
  const index = slides.findIndex(slide => !slide.ready);
  const detail = index < 0 ? "Зберігаємо готове озвучення."
    : slides[index]?.narration ? `Готуємо аудіозапис для слайда ${index + 1}.`
      : `Готуємо текст диктора для слайда ${index + 1}.`;
  return stage(steps.length - 2, detail, count(done, slides.length, "Слайдів з озвученням"));
}
