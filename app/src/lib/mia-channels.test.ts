import { expect, it } from "vitest";
import { describeChannel } from "./mia-channel-words";
import { overview } from "./mia-channel-words.fixture";
import { archivedReport, channelHint, channelTurn, type ChannelTalk } from "./mia-channels";
import { readCell } from "./youtube-growth/contracts";

function talk() {
  let last: ChannelTalk | undefined;
  return (words: string) => {
    const turn = channelTurn(words, last);
    if (turn && "talk" in turn) last = turn.talk;
    return turn;
  };
}
const asked = (words: string, last?: ChannelTalk) => { const turn = channelTurn(words, last); return turn && "ask" in turn ? turn.ask : turn; };

it("gives statistics, not the upload queue, for a report about the channels", () => {
  for (const words of ["Звіт про канали", "Дай мені звіт про канали та статистику", "Яка статистика на каналах", "Розкажи статистику ютуб", "Скільки переглядів на каналах?",
    "Покажи статистику", "скільки людей подивилось наші відео", "скільки у нас підписників", "Що нового на каналах", "зроби статистику каналів"])
    expect(asked(words), words).toMatchObject({ focus: "summary", scope: "both", span: "28" });
  expect(asked("Що у черзі на завантаження на YouTube?")).toMatchObject({ focus: "uploads" });
  expect(asked("Коли було останнє завантаження на дитячий канал")).toMatchObject({ focus: "uploads", scope: "kids" });
});

it("understands the channel, the period and the part that was asked for", () => {
  expect(asked("Статистика дитячого каналу за тиждень")).toEqual({ scope: "kids", span: "7", focus: "summary" });
  expect(asked("Які відео найпопулярніші на дорослому каналі за три місяці")).toEqual({ scope: "adult", span: "90", focus: "top" });
  expect(asked("Звідки приходять глядачі на YouTube")).toMatchObject({ focus: "traffic" });
  expect(channelTurn("Скільки переглядів на каналі сьогодні")).toMatchObject({ ask: { span: "7" }, intro: expect.stringContaining("беру тиждень") });
});

it("leaves advice, content requests and other statistics alone", () => {
  for (const words of ["Як збільшити перегляди на каналі?", "Порадь ідею для каналу", "Зроби для каналу ролик-огляд нових функцій застосунку", "Додай на сторінку YouTube огляд помилок завантаження",
    "Статистика навчання за тиждень", "Скільки коштує підписка", "Чому небо синє", "Розкажи про джерела енергії", "а за тиждень?"])
    expect(channelTurn(words), words).toBeUndefined();
});

it("never answers the same question twice in a row with the same report", () => {
  const ask = talk();
  const focus = (words: string) => { const turn = ask(words); return turn && "ask" in turn ? turn.ask.focus : turn; };
  expect(focus("Звіт про канали")).toBe("summary");
  expect(focus("Звіт про канали")).toBe("top");
  expect(focus("детальніше")).toBe("traffic");
  expect(focus("ще детальніше")).toMatchObject({ clarify: "part" });
  expect(focus("повтори")).toBe("traffic");
  expect(focus("ти не зрозуміла")).toMatchObject({ clarify: "part" });
  expect(focus("не те, я про завантаження")).toBe("uploads");
  expect(focus("звіт про завантаження на канали")).toMatchObject({ clarify: "same" });
  const other = talk();
  other("Що у черзі на завантаження на канали");
  expect(other("Що у черзі на завантаження на канали")).toMatchObject({ clarify: "same" });
});

it("goes through the parts in order when only the general question is repeated", () => {
  const ask = talk();
  const seen = Array.from({ length: 4 }, () => { const turn = ask("Звіт про канали"); return turn && "ask" in turn ? turn.ask.focus : turn; });
  expect(seen).toMatchObject(["summary", "top", "traffic", { clarify: "part" }]);
});

it("starts with the popular videos or the viewers without the word channel", () => {
  expect(asked("Які відео найпопулярніші")).toMatchObject({ focus: "top" });
  expect(asked("Звідки приходять глядачі")).toMatchObject({ focus: "traffic" });
  expect(asked("Знайди найкращі відео про динозаврів")).toBeUndefined();
});

it("never swaps a part named exactly for another one", () => {
  const ask = talk();
  ask("Звіт про канали"); ask("Звіт про канали");
  expect(ask("які відео найкращі")).toMatchObject({ clarify: "same" });
  expect(ask("повтори")).toMatchObject({ ask: { focus: "top" } });
  expect(ask("ні, не те")).toMatchObject({ clarify: "part" });
  expect(ask("перегляди й підписників")).toMatchObject({ ask: { focus: "summary" }, intro: "" });
});

it("continues a report with a short question and keeps what was not changed", () => {
  const last: ChannelTalk = { scope: "kids", span: "28", focus: "summary", told: ["summary"] };
  expect(asked("а за тиждень?", last)).toEqual({ scope: "kids", span: "7", focus: "summary" });
  expect(asked("а дорослий", last)).toEqual({ scope: "adult", span: "28", focus: "summary" });
  expect(asked("які відео найкращі", last)).toEqual({ scope: "kids", span: "28", focus: "top" });
  expect(channelTurn("Чому небо синє", last)).toBeUndefined();
});

it("says only the numbers Google gave", () => {
  const now = new Date("2026-12-28T10:00:00Z");
  const text = describeChannel(overview(), "summary", now);
  expect(text).toBe("Дитячий канал, з 19 грудня до 25 грудня. 120 переглядів, за попередні 7 днів було 90. Загальний час перегляду — 5 годин. Нових підписників — 2, за попередні 7 днів було 0.");
  expect(describeChannel(overview(), "top", now)).toContain("«Дроби без страху» — 81 перегляд; «Стародавня Греція» — 22 перегляди.");
  expect(describeChannel(overview(), "traffic", now)).toContain("пошук YouTube — 63 перегляди; інші джерела — 4 перегляди.");

  const gap = overview();
  if (gap.sections.summary.state === "ok") gap.sections.summary.report.rows[0]!.cells = [readCell(null), readCell(null), readCell(0)];
  expect(describeChannel(gap, "summary", now)).toContain("Кількості переглядів Google не віддав. Нових підписників немає");
  if (gap.sections.days.state === "ok") gap.sections.days.report.coverage = null;
  expect(describeChannel(gap, "summary", now)).toContain("ще не віддав даних");
});

it("marks unfinished numbers in every part", () => {
  const now = new Date("2026-12-28T10:00:00Z"), data = overview();
  for (const key of ["summary", "videos", "traffic"] as const) {
    const section = data.sections[key];
    if (section.state === "ok") section.report.rows[0]!.cells[0] = { value: 40, quality: "partial" };
  }
  for (const focus of ["summary", "top", "traffic"] as const) expect(describeChannel(data, focus, now)).toContain("Дані за період ще неповні.");
  expect(describeChannel(overview(), "top", now)).not.toContain("неповні");
});

it("keeps Google's numbers out of the archive and offers the other parts once", () => {
  expect(archivedReport({ scope: "both", span: "28", focus: "summary" })).not.toMatch(/перегляд/u);
  const last: ChannelTalk = { scope: "both", span: "28", focus: "summary", told: ["summary"] };
  expect(channelHint(last)).toContain("найкращі відео");
  expect(channelHint({ ...last, focus: "top", told: ["summary", "top"] })).toBe("");
});
