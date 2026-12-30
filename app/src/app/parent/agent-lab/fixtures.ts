import type { Source, Topic } from "./research";

export const topics: Topic[] = [
  { title: "ШІ для роботи з таблицями", demand: 24, news: 3, gap: 2 },
  { title: "Перевірка цифрових джерел", demand: 18, news: 2, gap: 1 },
  { title: "Відео з ШІ", demand: 42, news: 1, gap: 0 },
];
export const sources: Source[] = topics.flatMap(({ title }, i) =>
  ["Демо · довідка розробника", "Демо · дослідницький центр"].map((publisher, j) => ({
    publisher,
    topic: title,
    lesson: title + " · урок " + (j + 1),
    interval: j ? 7 : 1,
    checked: 0,
    approved: "v1",
    observed: i === 2 && !j ? "v2" : "v1",
  })),
);
