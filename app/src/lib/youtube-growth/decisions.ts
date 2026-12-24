import type { ActionStatus, ChangeActionInput, Result } from "./contracts/actions";
import { publicTextProblem } from "../youtube-public-text";

/** Which step may follow which (G3). `draft` after `approved` is what changing an approved variant does. */
const NEXT: Record<ActionStatus, readonly ActionStatus[]> = {
  draft: ["in_review", "rejected", "deferred"],
  in_review: ["draft", "approved", "rejected", "deferred"],
  approved: ["draft", "observed"],
  observed: ["evaluated"],
  evaluated: ["closed"],
  deferred: ["draft"],
  closed: [], rejected: [],
};
export const mayGo = (from: ActionStatus, to: ChangeActionInput["to"]): boolean => to === "plan" ? from === "draft" : NEXT[from].includes(to);
/** New wording is possible until the change is seen on YouTube. */
export const mayEdit = (status: ActionStatus): boolean => status === "draft" || status === "in_review" || status === "approved";

/** Why the numbers after the change may not be read as "it helped" (Q18). */
export function doubts(mixed: boolean, result: Pick<Result, "fewData"> | null): string[] {
  return [...(mixed ? ["Одночасно змінювали ще щось, тож причину визначити не можна."] : []), ...(result?.fewData ? ["Замало даних, різниця може бути випадковою."] : [])];
}

/**
 * The pilot of rule G1: a long video, seven full days, enough impressions and a click-through rate
 * strictly below the limit. A missing number is not a zero. It only filters rows the parent has
 * imported and looks at; nothing makes decisions out of it.
 */
export const G1 = { impressions: 1000, ctr: 1 };
export interface Reach { impressions: number | null; ctr: number | null }
export const lowReach = (r: Reach, limit = G1): boolean => r.impressions !== null && r.ctr !== null && r.impressions >= limit.impressions && r.ctr < limit.ctr;

const MODULE = /^\s*(?:модуль|module)\s*(\d+)/iu, same = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** What stops a title, and what is only worth a second look. */
export function titleCheck(text: string, current: string, others: string[], adult: boolean): { problem: string | null; hints: string[] } {
  const number = MODULE.exec(current)?.[1], hints: string[] = [];
  if (number && MODULE.exec(text)?.[1] !== number) hints.push(`Зникає номер модуля ${number}. Глядач шукає курс за ним.`);
  if (current && same(text) === same(current)) hints.push("Це та сама назва, що й зараз.");
  if (others.some(o => same(o) === same(text))) hints.push("Така назва вже є серед варіантів.");
  if (text.length > 60) hints.push("Довша за 60 знаків: на телефоні кінець не видно.");
  if (/\d+\s*%|гарант|100\s*балів|guarantee/iu.test(text)) hints.push("Схоже на обіцянку результату. Її має підтверджувати сам урок.");
  return { problem: publicTextProblem(text, "title", [], adult), hints };
}
