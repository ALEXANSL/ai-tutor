/**
 * Brand book v1 (docs/brand/brand-book.md §3): one colour and one icon per subject,
 * matched by the subject's Ukrainian name so courses and new subjects pick it up too.
 * The same colours are used by lesson decks (server/decks/design.ts DECK_THEME.subjects).
 */
export type SubjectIconKey = "math" | "ukrLang" | "ukrLit" | "worldLit" | "history" | "geography" | "english" | "german" | "informatics" | "nature" | "art" | "tech" | "book";

const RULES: [RegExp, SubjectIconKey, string][] = [
  [/математ|алгебр|геометр/iu, "math", "#3BA9FF"],
  [/українськ\S* мов/iu, "ukrLang", "#F2A900"],
  [/українськ\S* літ/iu, "ukrLit", "#FF7A50"],
  [/зарубіжн|світов\S* літ/iu, "worldLit", "#7C6CF0"],
  [/істор/iu, "history", "#C0662E"],
  [/географ/iu, "geography", "#22A66E"],
  [/природ|біолог/iu, "nature", "#22A66E"],
  [/англ/iu, "english", "#E5487D"],
  [/німец/iu, "german", "#1FA89B"],
  [/інформат/iu, "informatics", "#7C6CF0"],
  [/мистецт|музик|образотвор/iu, "art", "#FF5C8A"],
  [/технолог/iu, "tech", "#2EC4B6"],
];

export function subjectBrand(name: string | null | undefined): { icon: SubjectIconKey; color: string } {
  const hit = RULES.find(([re]) => re.test(name ?? ""));
  return hit ? { icon: hit[1], color: hit[2] } : { icon: "book", color: "#FF7A50" };
}
