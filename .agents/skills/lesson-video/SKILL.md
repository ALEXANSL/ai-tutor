---
name: lesson-video
description: Voice, MP4 and YouTube Shorts of AI-Tutor lessons. Use when changing or checking narration audio, pauses, the lesson video, the subscribe banner or intro, or vertical Shorts (app/src/server/decks/video*.ts, voice-check.ts, speech.ts, lib/youtube-short.ts).
---

# Lesson video (AI-Tutor)

The video is assembled by our own code (ffmpeg) from finished slides and recorded voice. It costs nothing; only the voice is paid. No external video service is needed for a lesson. The place of this step in the whole path: `docs/agents/lesson-pipeline.md`, steps 14–15.

## Voice
- The voice reads exactly the slide's `narration`. Change words there, never in the audio step. `speech.ts` only turns signs and numbers into words that are easy to say.
- A slide's recording is heard back and compared with the text; at most 2 takes per slide of a lesson, only a verified correct take is accepted. An incorrect or unchecked take is held separately from the accepted cache entry and blocks release; preserve previously accepted recordings. Audio is stored by a hash of the text: unchanged verified slides are not paid for twice. Do not start a new synthesis just to test the pipeline; investigate the saved recording first.
- One lesson has one voice. If ElevenLabs has too few characters left, the whole lesson starts with the reserve voice.
- Long silences are cut. A pause «подумай» is therefore said as «постав відео на паузу», not left as silence.

## MP4
- Rendered a few slides per job and resumed from the saved part. It needs the dedicated queue function that carries ffmpeg.
- Nothing is rendered before the release gate has passed. A re-render replaces the YouTube copy only when something audible or visible changed.
- Check a change with the unit tests (`video.test.ts`, `video-args.test.ts`) and one local render of an existing lesson; do not voice a new lesson for it.

## Shorts
- Vertical 1080×1920, 1–3 consecutive slides of one lesson that are clear without the rest, about 45 seconds of voice (15–70), never the title or closing slide. At most 4 automatic Shorts a week.
- Title and description pass the public text gate: no lesson numbers, textbook names or service words.

## Before you finish
Watch the rendered file: the voice matches the slide on screen, no silent gap longer than 2 seconds, no slide cut off, the last word is heard. Courses for adults go to their own channel and have their own rules (`app/prompts/deck_course.md`).
