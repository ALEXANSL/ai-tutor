---
name: lesson-agents
description: How the lesson agents of AI-Tutor work and how to change them without paid trials. Use before editing app/prompts/deck_team.md, subject_styles.md, math_deck.md, , deck_course.md, or app/src/server/decks (team, release gate, workflow), and when a lesson came out wrong, costs too much or goes round in circles.
---

# Lesson agents (AI-Tutor)

Read `docs/agents/lesson-pipeline.md` first: every step, who pays, the ceiling of calls, how a lesson ends. If this skill and that document disagree, the document wins.

## Rules of the owner (2027-01-01)
- The author's material says exactly which illustration each slide needs (`mustShow`), and the voice speaks only about what is on the slide.
- Completeness of the topic comes before length. There is no limit in minutes.
- Quality is made by the author. The reviewer checks facts, assembly and required learning outcomes and never looks for stylistic improvements. New school and course modules have one full independent review, then only the changed slides are rechecked. At most two targeted correction passes across release stages; a persistent critical remark holds the complete draft, never cuts slides or lowers severity.
- No experiments at the owner's expense: no paid lesson, trial or bulk check without a new «так» and a named price.

## A lesson came out wrong: where to fix it
1. Can code see it in the slide's data? Add a check to `authorFixes` in `team.ts` (see `lib/promised-visuals.ts`, `lib/counted-parts.ts`, `lib/lesson-coverage.ts`). The author then corrects it once, before anyone else is paid.
2. Can code draw it instead of an image model? Numbers, letters, labels, order and exact counts always can.
3. Is it about one subject? Edit that subject in `prompts/subject_styles.md` (maths: `math_deck.md`, `catalogue`): «Який зміст — який візуал», «Де помилялись найчастіше». The line «- Рецензент:» is the only one the reviewer gets; it must start exactly like that.
4. Only then touch the reviewer, and only for a mistake of fact, assembly or omission of a mandatory learning outcome.
5. For adult modules apply `deck_course.md` and verify exact author templates, official evidence, actions, authentic examples, correct answers, practical tasks, and both UA/EN variants; do not use the school charter. A missing fact, wrong audio/PDF or unverified service response blocks the next paid stage.

Never fix a mistake by adding another round of checking.

## Evaluate for free
- `npx vitest run src/server/decks/lesson-path.test.ts --project unit`: the whole lesson with invented agents, including ones that never agree. A new role or loop needs a ceiling there and in the document.
- A new check runs first over the slides of finished lessons (read from the database, never committed: the repository is public). Read at least 20 hits by eye; if more than a few are false, do not turn it on.
- `npx vitest run src/server/decks src/lib --project unit` and `npx tsc --noEmit`.
- Look at slides with `npm run demo` (`docs/demo-stand.md`) or the renderer, not by making a new lesson.

## When prompts change
Substantial changes of `app/prompts/*.md` need a review by the `pedagogue` agent (CLAUDE.md). Keep each prompt free of contradictions: search all prompts for the old rule before you add a new one. Never put the child's name, private data or textbook text into prompts, tests or the repository.
