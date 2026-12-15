---
name: ai-tutor-deck
description: Make a complete AI-TUTOR narrated lesson presentation (PPTX) for an 11-12 year old in Ukrainian - plan, slides, pictures, voice script in speaker notes, brand layouts, strict self-review - ready to upload to the AI-TUTOR app for voicing. Use when asked for a lesson, урок, презентацію or слайди for AI-TUTOR or for the daughter's school topic.
---

# Урок-презентація AI-TUTOR — від теми до готового PPTX

Тато (Алекс) пише одне речення: тему, предмет і, можливо, матеріал (фото сторінок, текст, свої побажання). Він не вчитель і не має підказувати, що робити далі. Ти робиш усе сам і не ставиш змістових питань — вирішуй у межах правил, а сумніви чесно познач у кінці.

Правила цього скілу лежать у `references/` — прочитай їх перед роботою:
- `references/brand-book.md` — кольори, шрифти, макети, Вогник;
- `references/lesson-plan.md` — як будуємо урок;
- `references/slide-images.md` — які картинки й як їх робити;
- `references/narration.md` — озвучка в нотатках `ОЗВУЧКА:`;
- `references/deck-review.md` — сувора перевірка.
Побажання тата до конкретного уроку мають перевагу над цими правилами, крім безпеки дитини, приватності й правдивості.

## Порядок роботи

1. **Матеріал.** Прочитай усе, що дав тато, повністю. Якщо матеріалу немає — візьми загальновідоме з предмета для 6 класу й перевір пошуком ключові факти.
2. **Задум.** Коротко покажи: що дитина знатиме / розумітиме / вмітиме, головні думки, гачок, «Ти дізнаєшся» (2–3 пункти). Не чекай відповіді — іди далі.
3. **План JSON.** Напиши `plan.json` (формат — нижче) на 32–48 слайдів за `lesson-plan.md`, з озвучкою за `narration.md`. Великий урок пиши частинами по 10–12 слайдів, але в один файл.
4. **Картинки.** За `slide-images.md`: для кожного слайда з полем `image` — фото, карта чи згенерована ілюстрація з назвою `slide-NN.jpg` у папці `images/`. Якщо картинку дістати не вдалося — зміни макет на `cards`/`steps`/`compare`, а не лишай порожнє.
5. **Перевірка й збірка.**
   ```
   python scripts/build_deck.py plan.json --images images --check-only
   python scripts/build_deck.py plan.json --images images --out "<Назва уроку>.pptx"
   ```
   Шрифти Unbounded / Nunito / Roboto Mono у твоєму Python можуть бути відсутні — це нормально: застосунок і Google Slides їх мають. Не замінюй шрифти.
6. **Рецензія.** Проведи сувору перевірку за `deck-review.md` (ніби ти інша людина). Виправ, перезбери, до двох кіл.
7. **Віддай татові:** файл PPTX, 2–3 речення, що вийшло, і що варто перевірити очима (сумнівні місця). Нагадай коротко, як озвучити: у застосунку → Майстерня ШІ → завантажити PPTX → позначка «Озвучити мою презентацію без змін».

## Формат plan.json
```json
{
  "title": "Як греки вигадали Олімпійські ігри",
  "subject": "Історія",
  "grade": "6 клас",
  "promise": ["чому ігри проводили в Олімпії", "хто міг стати олімпійцем"],
  "slides": [
    {"layout": "cover", "image": "slide-01.jpg", "mood": "wow", "narration": "За ці хвилини ти дізнаєшся…"},
    {"layout": "picture", "image": "slide-02.jpg", "heading": "…", "takeaway": "…", "caption": "Стадіон в Олімпії, Греція", "narration": "…"},
    {"layout": "side", "image": "slide-03.jpg", "heading": "…", "takeaway": "…", "narration": "…"},
    {"layout": "cards", "heading": "…", "items": [{"title": "Мир", "note": "війни зупиняли"}], "image": "slide-04.jpg", "narration": "…"},
    {"layout": "steps", "heading": "…", "items": [{"title": "Крок", "note": "пояснення"}], "narration": "…"},
    {"layout": "compare", "heading": "…", "items": [{"title": "Тоді", "note": "пункт\nпункт"}, {"title": "Тепер", "note": "пункт\nпункт"}], "narration": "…"},
    {"layout": "question", "heading": "Що отримував переможець?", "items": ["Золоту медаль", "Оливковий вінок"], "mood": "think", "narration": "…"},
    {"layout": "code", "heading": "…", "example": {"language": "html", "source": "<h1>Привіт</h1>", "highlight": ["<h1>"], "result": "Привіт"}, "narration": "…"},
    {"layout": "text_example", "heading": "…", "example": {"language": "Приклад", "source": "Атлети бігли до фінішу.", "highlight": ["фінішу"], "result": "…"}, "narration": "…"},
    {"layout": "quote", "takeaway": "дослівний уривок", "caption": "Автор, «Назва»", "narration": "дослівний уривок"},
    {"layout": "summary", "heading": "Забираємо з собою", "items": ["…", "…", "…"], "mood": "joy", "narration": "…"}
  ]
}
```
Повний робочий приклад: `python scripts/build_deck.py --example`.

`cards`: 2–4 пункти; `steps`: 3–5; `compare`: рівно 2 (пункти колонки через `\n`); `question`: 2–4 варіанти або без них; `summary`: 3. `image` необов'язкове для `cards`, `steps`, `question`, `quote`, `cover`; обов'язкове для `picture` і `side`.

## Чого не робити
- Не пиши номерів уроків, параграфів, сторінок, назв підручників, «за програмою НУШ».
- Не вставляй ім'я дитини чи особисті дані будь-куди.
- Не клади текст у згенеровані картинки й не роби слайди «картинкою з текстом» (весь слайд як одне зображення) — застосунок має бачити справжній текст.
- Не змінюй брендові кольори, шрифти й Вогника.
