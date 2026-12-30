// A signal is an aggregate for one topic, never an individual learner's record.
export const metrics = {
  demand: "Зростання запитів за місяць, %",
  news: "Незалежні новини за 7 днів",
  gap: "Незаповнені потреби аудиторії",
  evidence: "Актуальні першоджерела",
} as const;
export type Metric = keyof typeof metrics;
export type Skill = { name: string; metric: Metric; versions: number[] };
export type Example = { value: number; pass: boolean };
export type Agent = {
  name: string;
  skill: number;
  version: number;
  examples: (Example & { version: number })[];
};
export const skills: Skill[] = [
  { name: "Виявити зростання попиту", metric: "demand", versions: [15] },
  { name: "Відрізнити тренд від однієї новини", metric: "news", versions: [2] },
  {
    name: "Знайти прогалини в курсах конкурентів",
    metric: "gap",
    versions: [1],
  },
  { name: "Перевірити кількість джерел", metric: "evidence", versions: [2] },
];
export const agents: Agent[] = [
  "Аналітик попиту",
  "Редактор новин",
  "Дослідник конкурентів",
  "Фактчекер",
].map((name, skill) => ({ name, skill, version: 1, examples: [] }));

export function valid(n: number) {
  return Number.isSafeInteger(n) && n >= 0 && n <= 10000;
}

// Fit the closest integer lower bound satisfying every labeled example.
export function threshold(base: number, examples: Example[]) {
  if (!valid(base)) return null;
  let low = 0,
    high = 10000;
  for (const { value, pass } of examples) {
    if (!valid(value)) return null;
    if (pass) high = Math.min(high, value);
    else low = Math.max(low, value + 1);
  }
  return low > high ? null : Math.max(low, Math.min(high, base));
}

export type Topic = {
  title: string;
  demand: number;
  news: number;
  gap: number;
};
export type Source = {
  publisher: string;
  lesson: string;
  topic: string;
  interval: number;
  approved: string;
  observed: string | null;
  checked: number;
};
export function status(s: Source, day: number) {
  if (!s.observed?.trim() || !s.approved.trim()) return "Немає підтвердження";
  if (s.approved !== s.observed) return "Зміна — переглянути урок";
  if (
    !Number.isSafeInteger(day) ||
    !Number.isSafeInteger(s.checked) ||
    !valid(s.interval) ||
    day < s.checked ||
    day - s.checked >= s.interval
  )
    return "Потрібна перевірка";
  return "Без змін";
}

export function shortlist(
  topics: Topic[],
  sources: Source[],
  day: number,
  team: Agent[],
  catalog: Skill[],
) {
  return topics
    .map((topic) => {
      const rows = sources.filter((s) => s.topic === topic.title);
      const evidence = new Set(
        rows
          .filter((s) => status(s, day) === "Без змін")
          .map((s) => s.publisher.trim().toLowerCase())
          .filter(Boolean),
      ).size;
      const signals = { ...topic, evidence };
      const verdicts = team.map((a) => {
        const skill = catalog[a.skill]!;
        const cut = threshold(
          skill.versions[a.version - 1]!,
          a.examples.filter((x) => x.version === a.version),
        );
        const value = signals[skill.metric];
        return {
          name: a.name,
          metric: skill.metric,
          value,
          cut,
          pass: cut !== null && valid(value) && value >= cut,
        };
      });
      // Neither custom skills nor training may bypass source review.
      const ready =
        evidence >= 2 &&
        rows.every((s) => status(s, day) === "Без змін") &&
        Object.keys(metrics).every((key) =>
          verdicts.some((v) => v.metric === key),
        ) &&
        verdicts.every((v) => v.pass);
      return { ...signals, verdicts, ready };
    })
    .sort(
      (a, b) =>
        Number(b.ready) - Number(a.ready) ||
        b.demand - a.demand ||
        b.gap - a.gap,
    );
}
