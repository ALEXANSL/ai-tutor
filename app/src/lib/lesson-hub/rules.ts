import { homeworkSteps, type HomeworkWork } from "@/lib/homework";

/** Child Hub T20 (D-256): what must come before a finished homework, set by the parent. Everything is off
 * by default. The rules never close the lesson, the mission, the dialogue, an explanation or a check. */
export const RULES = {
  lesson: { title: "Дослухати урок", about: "Прослухано щонайменше 90% озвучення презентації цієї теми." },
  mission: { title: "Пройти Місію Вогника", about: "Спробувати відповісти на кожне питання. Правильність не важлива." },
  explain: { title: "Отримати пояснення завдання", about: "Репетитор пояснює, як виконати, без готової відповіді." },
  attempt: { title: "Показати свою спробу", about: "Після пояснення дитина надсилає свою відповідь або її початок на перевірку." },
} as const;
export type RuleName = keyof typeof RULES;
export const RULE_NAMES = Object.keys(RULES) as RuleName[];
export type RuleSet = Partial<Record<RuleName, boolean>>;
export interface LearningRules {
  all: RuleSet;
  /** Only the differences from `all`: an explicit `false` wins over a general `true`. */
  subjects: Record<string, RuleSet>;
  /** The local day on which no rule applies. */
  offOn: string | null;
}
export const NO_RULES: LearningRules = { all: {}, subjects: {}, offOn: null };

/** Stored or submitted data: anything unknown is dropped. */
export function cleanRules(raw: unknown): LearningRules {
  const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const set = (value: unknown): RuleSet => Object.fromEntries(RULE_NAMES.flatMap(name => typeof record(value)[name] === "boolean" ? [[name, record(value)[name]]] : []));
  const { all, subjects, offOn } = record(raw);
  return {
    all: set(all),
    subjects: Object.fromEntries(Object.entries(record(subjects)).map(([id, value]) => [id, set(value)] as const).filter(([, value]) => Object.keys(value).length)),
    offOn: typeof offOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(offOn) ? offOn : null,
  };
}

export function activeRules(rules: LearningRules, subjectId: string, today: string): RuleName[] {
  if (rules.offOn === today) return [];
  return RULE_NAMES.filter(name => rules.subjects[subjectId]?.[name] ?? rules.all[name] ?? false);
}

/** What is still to be done before a finished homework of this lesson. */
export interface HomeworkGate {
  /** The presentation to finish and the part already heard, in whole percent. */
  lesson?: { deckId: string; percent: number };
  mission?: { deckId: string; left: number };
  explain?: true;
  attempt?: true;
}
export type GateStep = { rule: RuleName; text: string; href?: string };

/** A work that already has its result stays open: a rule switched on later does not take it back. */
export function openSteps(gate: HomeworkGate, work: Pick<HomeworkWork, "turns"> | null | undefined): GateStep[] {
  const done = homeworkSteps(work);
  if (done.made) return [];
  return [
    ...(gate.lesson ? [{ rule: "lesson" as const, text: `Дослухай урок: зараз прослухано ${gate.lesson.percent}%`, href: `/presentations/${gate.lesson.deckId}` }] : []),
    ...(gate.mission ? [{ rule: "mission" as const, text: `Пройди Місію Вогника: залишилося питань — ${gate.mission.left}`, href: `/presentations/${gate.mission.deckId}` }] : []),
    // An attempt is checked against the explained condition, so it needs the explanation too.
    ...((gate.explain || gate.attempt) && !done.explained ? [{ rule: "explain" as const, text: "Попроси пояснити завдання" }] : []),
    ...(gate.attempt && !done.tried ? [{ rule: "attempt" as const, text: "Покажи свою спробу" }] : []),
  ];
}
