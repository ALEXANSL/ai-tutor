import { z } from "zod";
import { PROMO_WISHES_MAX, promoRunBase } from "./promo";

/** D-263: «Обрати наступний курс» (docs/marketing/staff.md). Choosing never starts making a course. */
export const COURSE_MODULES = { min: 4, max: 5 } as const, COURSE_IDEAS_MAX = 5;
const text = (max: number) => z.string().trim().min(1).max(max);
export const courseIdeaSchema = z.strictObject({
  title: text(100), skill: text(300), audience: text(300), outcome: text(300), example: text(300), tool: text(200), modules: z.array(text(300)).min(COURSE_MODULES.min).max(COURSE_MODULES.max),
  gap: text(500), why: text(700), order: text(500), risk: text(500),
  /** Only an address the search really returned. Without one the need is the team's guess, and the page says so. */
  source: z.string().nullable(),
});
export type CourseIdea = z.infer<typeof courseIdeaSchema>;

/** Counted by code from the journal of AI calls. `modules` is how many of our own modules it is measured on; 0 means a rough estimate. */
export const coursePriceSchema = z.strictObject({ moduleUsd: z.number().positive(), modules: z.int().nonnegative() });
export type CoursePrice = z.infer<typeof coursePriceSchema>;
export const courseUsd = (price: CoursePrice, modules: number) => Math.ceil(price.moduleUsd * modules);

export const courseChoiceSchema = z.strictObject({ summary: z.string().max(1000), ideas: z.array(courseIdeaSchema).max(COURSE_IDEAS_MAX) });
export type CourseChoice = z.infer<typeof courseChoiceSchema>;
export const courseRunSchema = promoRunBase.extend({ plan: courseChoiceSchema.nullable(), price: coursePriceSchema.nullable() });
export type CourseRun = z.infer<typeof courseRunSchema>;
export interface CourseChoices { skill: string; latest: CourseRun | null; /** The newest finished comparison, when the latest run has none. */ previous: CourseRun | null }

export const startCoursesInput = z.strictObject({ wishes: z.string().trim().max(PROMO_WISHES_MAX) });
export const draftCourseInput = z.strictObject({ run: z.uuid(), index: z.int().min(0).max(COURSE_IDEAS_MAX - 1) });
