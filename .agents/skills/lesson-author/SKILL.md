---
name: lesson-author
description: Write a narrated school lesson (slides, drawings, narration, sources) inside a Claude or ChatGPT subscription, with no paid API calls. Use when asked to create, rewrite or repair a lesson for AI-Tutor outside the app's paid pipeline.
---

# Lesson author (D-267)

You write one `lesson.json`. Code draws it, another company's model reviews it (`lesson-review`), the app only voices it. Never call a paid API and never start lesson preparation in the app.

## Where files live
The repository is public. Lesson texts, textbook pages and reviews never go into it. Keep them in the private folder you were given, one folder per lesson.

## Order of work
1. **Collect sources first.** The textbook pages for the topic, then official or reference pages. Save the exact words you rely on. Without a source you can quote, leave the statement out.
2. **Read the rules** in `app/prompts/deck_team.md`: `charter` and `teacher`, plus the part of `app/prompts/subject_styles.md` for the subject, and the skill `lesson-visual-style`. They are the same rules the app uses; do not copy them here.
3. **Plan**: what the child will be able to do, then the chain of slides. One idea per slide.
4. **Write all slides**, then draw. For every slide ask: what must the child SEE to understand this sentence? Numbers and shapes go to `sketch.figures` (you name numbers, code computes places; kinds are in `app/src/lib/exact-figures.ts`), processes and comparisons to `diagram`, solutions to `board`, real things to a photo.
5. **Check with code**: `cd app && npm run -s lesson -- check <lesson.json>`. Fix everything it names.
6. **Look at every finished slide**: `npm run -s lesson -- render <lesson.json> <slides.pptx>`, turn it into pictures (`soffice --headless --convert-to pdf`, then `pdftoppm -r 60 -png`) and open them. Read the narration of each slide while looking at it. Photos are not in this preview; say so in the handover.
7. **Hand over** the folder and the output of `npm run -s lesson -- hash <lesson.json>`.

## Repairing a lesson
Fix what the remarks name, all in one pass, and every other slide with the same mistake. Do not rewrite slides nobody complained about: unchanged narration keeps its recording. After two rounds with the same remark, remove the drawing or the slide.

## lesson.json
`{ "title", "subject", "math": true|false, "slides": [...], "facts": [{ "slide", "claim", "source", "quote" }] }`
Slide fields are in `app/src/lib/lesson-slide-plan.ts` (`slidePlanSchema`). `heading` and `narration` are required, leave out what a slide does not have. The first slide has `"cover": true`, the last `"outro": true`. Each statement of fact in the lesson needs an entry in `facts`; facts that follow from a calculation on the slide do not.

## Done means
- `check` prints OK.
- You looked at every slide, and the drawing shows what the voice says at that moment.
- A question on a slide has its answer options on the same slide, and the answer comes on the next one.
- No lesson numbers, § or textbook names on screen or in the voice; no name of the child.
- You say plainly what you could not verify. You never call your own lesson reviewed.
