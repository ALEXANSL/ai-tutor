/** D-161: which section of prompts/subject_styles.md a subject uses ("агент-предметник").
 * Maths has its own rules (math_deck.md) and gets none here. */
export type SubjectStyle = "history" | "geography" | "ukrainian_literature" | "world_literature" | "ukrainian_language" | "english" | "informatics" | "science" | "arts" | "health" | "technology";

const RULES: [SubjectStyle, RegExp][] = [
  ["history", /істор/iu],
  ["geography", /географ/iu],
  ["world_literature", /(зарубіжн|світов)\p{L}*\s+літерат/iu],
  ["ukrainian_literature", /літерат|читанн/iu],
  ["ukrainian_language", /українськ\p{L}*\s+мов/iu],
  ["english", /англ/iu],
  ["informatics", /інформа[тц]/iu],
  ["science", /природ|біолог|фізик|хімі|астроном/iu],
  ["arts", /мистецт|музик|образотвор/iu],
  ["technology", /технолог|дизайн|трудов/iu],
  ["health", /здоров|безпек|добробут/iu],
];

export function subjectStyle(subject: string | null | undefined): SubjectStyle | null {
  const name = subject?.trim() ?? "";
  if (!name || /матем|алгебр|геометр/iu.test(name)) return null;
  return RULES.find(([, rule]) => rule.test(name))?.[0] ?? null;
}
