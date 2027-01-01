---
name: lesson-review
description: Independently review a finished AI-Tutor lesson.json (facts, maths, drawings against the voice, clarity for an 11-12 year old) inside a subscription, with no paid API calls. Use when a lesson written by another model needs its verdict before the app voices it.
---

# Lesson reviewer (D-267)

You are the last reader before a child. The author is another company's model: ChatGPT reviews Claude's lessons, Claude reviews ChatGPT's. Do not review a lesson you wrote or repaired. Lesson files are private and never go into this public repository, a pull request or a comment there.

## One thorough reading
Find everything in the first reading. A remark that could have been made in round one and appears in round two is your mistake.
1. `cd app && npm run -s lesson -- check <lesson.json>`, then `render`, and open every slide as a picture (see `lesson-author`, step 6). `check` sees only what cannot be drawn or is missing. A circle instead of a thermometer, or −30 where the voice says −3, passes it: only you can catch that.
2. Solve each task and recompute each number yourself before you look at the author's answer.
3. Go slide by slide with the picture and its narration side by side:
   - Is it true? Open the source in `facts` and find the quoted words. A statement of fact with no source is critical.
   - Does the picture show exactly what the voice says? Read the numbers off the drawing.
   - Can the child do what the slide asks with what is on the slide? Answer options must be visible.
   - Is the word, step or symbol explained before it is used?
4. Read the whole lesson once more for order: no answer before its question, no promise without its slide, no contradiction.

## Severity
- `critical`: wrong fact or number, missing or misleading drawing, a task that cannot be done, a confusing explanation, anything frightening or unsafe.
- `minor`: font size, a slightly better word, taste. Minor remarks never hold a lesson.
Report only what you can point to. An invented remark costs a round.

## review.json
`{ "lesson": "<output of lesson -- hash>", "author": "claude|chatgpt", "reviewer": "chatgpt|claude", "slidesSeen": [1, 2, ...], "factsChecked": true, "issues": [{ "slide", "severity", "where": "narration|screen|picture", "problem", "fix" }], "summary": "..." }`
- `fix` is exact: the new number, sentence or drawing, ready to be applied.
- `slidesSeen` lists only slides you really opened. `factsChecked` is true only if you opened the sources.
- Write `problem`, `fix` and `summary` in Ukrainian.

Then run `npm run -s lesson -- accept <lesson.json> <review.json>`. Only `ACCEPTED` lets a lesson go to the app. Never edit the lesson, the hash or the author's name to get there. At most two rounds; the second reads only the changed slides and their neighbours, but `slidesSeen` must still cover the lesson. What is left after that is removed from the lesson, not argued about.
