import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";

// Synthetic practice rounds in docs/child-lesson-hub/fixtures (see the README there).
const rounds = ["math-fractions", "geography-map"];

const text = z.string().min(1);
const direction = z.enum(["n", "ne", "e", "se", "s", "sw", "w", "nw"]);
const percent = z.number().min(0).max(100);

// Strict objects: an unknown field (a key, a score, markup) fails the parse.
const graphic = z.discriminatedUnion("kind", [
  z
    .strictObject({
      kind: z.literal("parts"),
      shape: z.enum(["circle", "bar"]),
      total: z.int().min(2),
      filled: z.int().min(0),
      alt: text,
    })
    .refine((g) => g.filled <= g.total),
  z.strictObject({
    kind: z.literal("numberLine"),
    from: z.number(),
    to: z.number(),
    divisions: z.int().min(1),
    points: z.array(z.strictObject({ at: z.int().min(0), label: text })),
    alt: text,
  }),
  z.strictObject({
    kind: z.literal("compass"),
    arrow: direction.optional(),
    center: text.optional(),
    points: z.array(z.strictObject({ label: text, direction })).optional(),
    alt: text,
  }),
  z.strictObject({
    kind: z.literal("scaleBar"),
    segments: z.int().min(1),
    segmentCm: z.number().positive(),
    valuePerSegment: z.number().positive(),
    unit: z.enum(["м", "км"]),
    alt: text,
  }),
  z.strictObject({
    kind: z.literal("contours"),
    rings: z
      .array(z.strictObject({ cx: percent, cy: percent, rx: percent, ry: percent, label: text.optional() }))
      .min(2),
    points: z.array(z.strictObject({ label: text, x: percent, y: percent })),
    alt: text,
  }),
]);

const option = z.strictObject({ id: text, text, graphic: graphic.optional() });
const question = z.strictObject({
  questionId: text,
  revision: z.int().min(1),
  type: z.enum(["single_choice", "image_choice", "true_false"]),
  prompt: text,
  graphic: graphic.optional(),
  options: z.array(option).min(2).max(4),
});
const publicRound = z.strictObject({
  roundId: text,
  lessonRevision: text,
  objectives: z.array(z.strictObject({ objectiveId: text, text })).min(2).max(3),
  slots: z
    .array(
      z.strictObject({
        slotId: text,
        objectiveId: text,
        anchorSlideId: text,
        question,
        // Same slot, so the spare always shares the objective of the main question.
        spare: question,
      }),
    )
    .min(4)
    .max(6),
});
const privateRound = z.strictObject({
  roundId: text,
  lessonRevision: text,
  questions: z.record(
    text,
    z.strictObject({ correctOptionId: text, hint: text, wrong: z.record(text, text), solution: text }),
  ),
});

function read(name: string): unknown {
  const url = new URL(`../../../docs/child-lesson-hub/fixtures/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8"));
}

function keysOf(value: unknown): string[] {
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => [key, ...keysOf(child)]);
}

/** Value of an option that is a fraction, either as LaTeX text or as a `parts` picture. */
function fractionValue(o: z.infer<typeof option>): number | null {
  if (o.graphic?.kind === "parts") return o.graphic.filled / o.graphic.total;
  const match = /^\$\\frac\{(\d+)\}\{(\d+)\}\$$/.exec(o.text);
  return match ? Number(match[1]) / Number(match[2]) : null;
}

const unique = (values: unknown[]) => new Set(values).size === values.length;

describe.each(rounds)("lesson hub fixtures: %s", (name) => {
  const rawPublic = read(`${name}.public.json`);
  const open = publicRound.parse(rawPublic);
  const secret = privateRound.parse(read(`${name}.private.json`));
  const questions = open.slots.flatMap((slot) => [slot.question, slot.spare]);

  it("has matching identity and unique ids", () => {
    expect(secret.roundId).toBe(open.roundId);
    expect(secret.lessonRevision).toBe(open.lessonRevision);
    expect(unique(open.objectives.map((o) => o.objectiveId))).toBe(true);
    expect(unique(open.slots.map((s) => s.slotId))).toBe(true);
    expect(unique(questions.map((q) => q.questionId))).toBe(true);
    for (const q of questions) expect(unique(q.options.map((o) => o.id)), q.questionId).toBe(true);
  });

  it("covers every objective and only known ones", () => {
    const declared = open.objectives.map((o) => o.objectiveId).sort();
    expect([...new Set(open.slots.map((s) => s.objectiveId))].sort()).toEqual(declared);
  });

  it("uses every question type", () => {
    const types = new Set(open.slots.map((s) => s.question.type));
    expect([...types].sort()).toEqual(["image_choice", "single_choice", "true_false"]);
  });

  it("has options that fit the question type", () => {
    for (const q of questions) {
      if (q.type === "true_false") expect(q.options.map((o) => o.text)).toEqual(["Так", "Ні"]);
      // Every option of an image choice is a picture (with alt, by schema); no other type has one.
      for (const o of q.options) expect(Boolean(o.graphic), q.questionId).toBe(q.type === "image_choice");
    }
  });

  it("has one key per question, with an explanation for each wrong option only", () => {
    expect(Object.keys(secret.questions).sort()).toEqual(questions.map((q) => q.questionId).sort());
    for (const q of questions) {
      const key = secret.questions[q.questionId]!;
      const ids = q.options.map((o) => o.id);
      expect(ids, q.questionId).toContain(key.correctOptionId);
      expect(Object.keys(key.wrong).sort(), q.questionId).toEqual(
        ids.filter((id) => id !== key.correctOptionId).sort(),
      );
    }
  });

  it("varies the position of the correct option", () => {
    const positions = questions
      .filter((q) => q.type !== "true_false")
      .map((q) => q.options.findIndex((o) => o.id === secret.questions[q.questionId]!.correctOptionId));
    expect(new Set(positions).size).toBeGreaterThanOrEqual(3);
  });

  it("keeps private fields and scores out of the public file", () => {
    const forbidden = ["correctOptionId", "correct", "answer", "hint", "wrong", "solution", "score", "scores", "stars"];
    expect(keysOf(rawPublic).filter((key) => forbidden.includes(key))).toEqual([]);
  });

  it("has no two options with the same text or the same fraction value", () => {
    for (const q of questions) {
      expect(unique(q.options.map((o) => o.text)), q.questionId).toBe(true);
      const values = q.options.map(fractionValue).filter((v) => v !== null);
      expect(unique(values), q.questionId).toBe(true);
    }
  });
});
