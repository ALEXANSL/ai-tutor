import { z } from "zod";

/**
 * D-203 (Alex 2026-12-16): the author of a course can add their own screenshots (a real prompt, a
 * settings screen, a fake shop page…). They are stored privately in the deck image bucket and the
 * deck team puts each one on the slide it fits, whole and uncropped, instead of a made-up picture.
 */
export const COURSE_MEDIA_MAX = 20;
export const COURSE_MEDIA_MAX_BYTES = 10 * 1024 * 1024;
export const COURSE_MEDIA_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH = new RegExp(`^course-media/${UUID}/${UUID}\\.(png|jpg|jpeg|webp)$`);

export const courseMediaSchema = z.object({
  path: z.string().regex(PATH),
  /** What the screenshot shows, in the author's words: the team needs it to pick the slide. */
  caption: z.string().trim().min(3, "Підпиши кожен скріншот: що на ньому показано.").max(300),
  /** D-219: the author looked at it in the viewer and pressed «Прийняти». */
  reviewed: z.boolean().optional(),
}).strict();
export type CourseMedia = z.infer<typeof courseMediaSchema>;
/** A draft may hold a screenshot whose caption is still empty. */
export const courseMediaDraftSchema = courseMediaSchema.extend({ caption: z.string().max(300) });

export const courseMediaPrefix = (family: string) => `course-media/${family.toLowerCase()}/`;
export const courseMediaExtension = (name: string) => {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return ext in COURSE_MEDIA_TYPES ? ext : null;
};
/** The short name the deck team uses for a screenshot (in the order the author added them). */
export const ownMediaKey = (index: number) => `own-${index + 1}`;
/** photoQuery of a slide that shows the author's screenshot. */
export const OWN_MEDIA_QUERY = /^own:(own-\d{1,2})$/u;
