# Тренувальні раунди «Місія Вогника»

Синтетичні раунди, написані вручну, для тестів і розробки. 6 клас: `math-fractions` (частини цілого, рівні дроби, скорочення) та `geography-map` (напрямки, масштаб, горизонталі).

Ключі тут вигадані для тестів і лежать у публічному репозиторії. Для справжнього уроку дитини їх не використовувати: у застосунку ключі зберігає сервер і не віддає разом із питанням.

## Файли

- `<назва>.public.json`: те, що можна показати дитині. `roundId`, `lessonRevision`, `objectives` (2–3 цілі), `slots` (4–6). Слот: `slotId`, `objectiveId`, `anchorSlideId`, `question` і запасне `spare` тієї самої цілі.
- `<назва>.private.json`: `questions`, де для кожного `questionId` є `correctOptionId`, `hint`, `wrong` (пояснення кожної неправильної відповіді) та `solution`.

Питання: `questionId`, `revision`, `type` (`single_choice`, `image_choice`, `true_false`), `prompt`, необов’язковий `graphic`, `options` (`id`, `text`, для `image_choice` ще `graphic`). Формули пишуться в `$...$` (LaTeX). Балів і зірочок немає, будь-яке питання можна пропустити.

## Графіка

Лише дані, без HTML, JS чи посилань. Кожна має `alt`, який описує малюнок і не називає відповідь.

| `kind` | Поля |
|---|---|
| `parts` | `shape` (`circle` або `bar`), `total`, `filled` |
| `numberLine` | `from`, `to`, `divisions`, `points: [{at, label}]` (`at` це номер поділки) |
| `compass` | північ завжди вгорі; або `arrow`, або `center` і `points: [{label, direction}]`; напрямки `n ne e se s sw w nw` |
| `scaleBar` | `segments`, `segmentCm`, `valuePerSegment`, `unit` (`м` або `км`) |
| `contours` | поле 100×100; `rings: [{cx, cy, rx, ry, label?}]` від зовнішнього до внутрішнього, `points: [{label, x, y}]` |

## Як додати раунд

1. Створи пару файлів `<назва>.public.json` і `<назва>.private.json`.
2. Додай `<назва>` до списку `rounds` у `app/src/lib/lesson-hub-fixtures.test.ts`.
3. Запусти `cd app && npx vitest run --project unit src/lib/lesson-hub-fixtures.test.ts`.
4. Розв’яжи кожне питання лише за публічним файлом і порівняй із ключем. Правильна відповідь рівно одна, її місце змінюється, порядок і `alt` її не підказують.
