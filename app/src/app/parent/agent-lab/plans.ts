const briefs = new Map([
  [
    "ШІ для роботи з таблицями",
    {
      level: "Початковий · базові формули",
      tools: "Браузер, Google Sheets, тестова CSV-таблиця",
      lessons: [
        "Підготовка таблиці витрат",
        "Очищення дат і пропусків",
        "Формула підсумку за категоріями",
        "Перевірка звіту вручну",
        "Практикум із пошуку дублікатів",
      ],
    },
  ],
  [
    "Перевірка цифрових джерел",
    {
      level: "Початковий · пошук у браузері",
      tools: "Браузер, два публічні джерела, редактор нотаток",
      lessons: [
        "Розбір однієї новини на твердження",
        "Пошук першоджерела",
        "Звірка дати й контексту",
        "Висновок із посиланнями",
        "Практикум зі спростування цитати",
      ],
    },
  ],
  [
    "Відео з ШІ",
    {
      level: "Середній · базовий монтаж",
      tools: "Редактор відео, запис екрана, демонстраційні кліпи",
      lessons: [
        "Сценарій одного ролика",
        "Розкадрування",
        "Монтаж демокліпів",
        "Субтитри та експорт",
        "Практикум із перевірки звуку",
      ],
    },
  ],
]);

export function coursePlan(
  title: string,
  count: number,
  fixed: string,
  rate: string,
) {
  const brief = briefs.get(title);
  if (!brief || (count !== 4 && count !== 5)) return null;
  const cents = (s: string) =>
    /^\d{1,6}(?:\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
  const setup = cents(fixed),
    minute = cents(rate);
  return {
    title,
    level: brief.level,
    tools: brief.tools,
    owner:
      "Перегляд перед публікацією. Для закритих екранів — вхід у демопрофіль.",
    modules: brief.lessons
      .slice(0, count)
      .map((topic) => ({ topic, minutes: 20 })),
    minutes: count * 20,
    budgetUSD:
      setup === null || minute === null
        ? null
        : (setup + count * 20 * minute) / 100,
  };
}
