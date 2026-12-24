import { expect, it } from "vitest";
import type { CatalogItem } from "./brainstorm";
import { oneSlip, searchRooms, searchWithDays } from "./jarvis-search";

/** Made-up discussions: id, title, question, what was said. Several are deliberately alike. */
const ROOMS: [string, string, string, string[]][] = [
  ["course-kids", "Курс ШІ для школярів", "Який курс зробити для дітей 10–12 років?", ["Озвучення лише після затвердження сценарію", "Шість модулів по десять хвилин", "Без реєстрації дітей у сторонніх сервісах"]],
  ["course-adults", "Курс ШІ для дорослих новачків", "З чого почати курс для дорослих?", ["Модулі до п'ятнадцяти хвилин", "Скриншоти без списку чатів", "Канал окремий від дитячого"]],
  ["course-price", "Ціна платного курсу", "Скільки коштуватиме курс на сайті?", ["Перший модуль безкоштовний", "Ціна 19 євро за весь курс", "Оплата карткою через сайт"]],
  ["voice-pick", "Вибір голосу диктора", "Який голос узяти для уроків?", ["Чоловічий голос для історії", "ElevenLabs лише для фінальної версії", "Паузи не довші за дві секунди"]],
  ["voice-cost", "Вартість озвучення", "Як зменшити витрати на озвучення?", ["OpenAI для чернеток", "Ліміт 50 доларів на місяць", "Повторно використовувати готові фрагменти"]],
  ["yt-growth", "Ріст каналу YouTube", "Як збільшити перегляди?", ["Обкладинка з одним об'єктом", "Назва без номера уроку", "Плейлисти за класами"]],
  ["yt-shorts", "Короткі ролики Shorts", "Чи робити вертикальні відео?", ["Три Shorts на тиждень", "Вирізати з готових уроків", "Музика тихіша за голос"]],
  ["yt-comments", "Коментарі на каналі", "Чи відкривати коментарі?", ["Дитячий канал без коментарів", "Відповідати на пошту раз на тиждень"]],
  ["math-notebook", "Дроби в зошиті", "Як показувати розв'язки з математики?", ["Розв'язок одразу під умовою", "Риска дробу горизонтальна", "Клітинка 5 мм"]],
  ["math-geometry", "Геометричні побудови", "Як малювати кути й трикутники?", ["Креслення будує код, а не модель", "Підписи вершин латиницею"]],
  ["history-greece", "Давня Греція", "Які картинки для уроку історії?", ["Справжні фото Акрополя", "Мапа Егейського моря українською", "Без вигаданих портретів"]],
  ["history-rome", "Давній Рим", "Що показати про імперію?", ["Реконструкція Колізею за джерелами", "Мапа доріг імперії"]],
  ["geo-minerals", "Мінерали й гірські породи", "Які зразки показати з географії?", ["Фото граніту й базальту", "Шкала твердості Мооса"]],
  ["lit-myths", "Міфи народів світу", "Чи не занадто дитячий мультфільм?", ["Серйозніший тон для шестикласниці", "Персонажі за класичною іконографією"]],
  ["lit-poems", "Вивчення віршів", "Як допомогти запам'ятати вірш?", ["Повторювати через день", "Асоціації з картинками", "Читати вголос разом"]],
  ["homework", "Домашні завдання", "Чи показувати відповідь одразу?", ["Підказки сходинками, відповідь після спроби", "Прострочене в окремій вкладці"]],
  ["exam-prep", "Підготовка до контрольної", "Як повторювати перед контрольною?", ["П'ять завдань щодня", "Помилки повертаються за три дні"]],
  ["points", "Бали й нагороди", "Чи потрібна гейміфікація?", ["Бали після оформлення екрана уроку", "Без рейтингів між дітьми"]],
  ["child-screen", "Екран дитини", "Що показати на головній?", ["Одна велика кнопка", "Предмети картками", "Вогник лише на вітанні"]],
  ["parent-screen", "Кабінет тата", "Що прибрати з меню?", ["Одна головна дія на сторінці", "Рідкісні дії в меню з трьома крапками"]],
  ["pin", "Режим тата і PIN", "Чи виходити автоматично?", ["Режим без тайм-ауту", "PIN вводить лише людина"]],
  ["privacy", "Приватність дитини", "Які дані бачать моделі?", ["Ім'я дитини не передавати", "Приватні розмови поза пам'яттю"]],
  ["backup", "Резервні копії", "Де зберігати архів розмов?", ["Копія раз на тиждень на диск", "Перевіряти контрольну суму"]],
  ["db-speed", "Повільна база даних", "Чому сторінки відкриваються довго?", ["Кеш для списку уроків", "Індекс Supabase на завданнях"]],
  ["deploy", "Випуск на робочий сайт", "Коли викладати зміни?", ["Зливати після зелених перевірок", "Vercel збирає три проєкти"]],
  ["pr-450", "Перевірка PR 450", "Чи готова панель доказів?", ["PR 450 залежить від 447", "Тести на вигаданих даних"]],
  ["pr-45", "Стара правка PR 45", "Чи закрити стару правку?", ["PR 45 закрити без злиття"]],
  ["codex-split", "Розподіл роботи з Codex", "Хто що робить?", ["Codex пише тести, Claude інтерфейс", "Не більше двох кіл рев'ю"]],
  ["models", "Вибір моделей", "Яку модель брати для чернеток?", ["Gemini для картинок", "Легка модель для рутини", "Найсильніша для дизайну"]],
  ["pictory", "Мультфільм про динозаврів", "Чи вистачить кредитів Pictory?", ["21 серія по хвилині", "Герої однакові в усіх серіях"]],
  ["news", "Щотижневі новини ШІ", "Який формат випуску?", ["Не схоже на урок", "Жива ведуча на світлому тлі", "Джерела перевіряти двічі"]],
  ["site", "Сайт для продажу курсів", "Що робити з новим доменом?", ["Реєстрація й оплата пізніше", "Спершу дві сторінки"]],
  ["books", "Книги на Amazon", "Що робити з книгами?", ["Рекламу зупинити", "Книга рецептів як відеокурс"]],
  ["travel", "Уроки під час подорожі", "Як учитися без інтернету?", ["Завантажувати уроки наперед", "Літак і потяг без мережі"]],
  ["english", "Англійська версія курсу", "Чи перекладати курс?", ["Окремий плейлист англійською", "Текст на слайдах перекласти"]],
];
/** 50 questions the way a parent asks them: other endings, slips, dictation, names in Cyrillic, few of the same words. */
const QUESTIONS: [string, string][] = [
  ["Що ми вирішили про озвучення курсу для школярів?", "course-kids"], ["коли озвучувати, до сценарію чи після", "course-kids"], ["скільки модулів у дитячому курсі", "course-kids"],
  ["курс для дорослих", "course-adults"], ["скриншоти для курсу", "course-adults"], ["ціна курсу", "course-price"], ["скільки коштує курс на сайті", "course-price"], ["оплата карткою", "course-price"],
  ["який голос диктора ми обрали", "voice-pick"], ["елевенлабс", "voice-pick"], ["паузи в голосі", "voice-pick"], ["витрати на озвучку", "voice-cost"], ["ліміт доларів на місяць", "voice-cost"],
  ["ютуб перегляди", "yt-growth"], ["якою має бути обкладинка", "yt-growth"], ["плейлисти за класом", "yt-growth"], ["шортс", "yt-shorts"], ["вертикальне відео", "yt-shorts"], ["чи відкриті коментарі на дитячому каналі", "yt-comments"],
  ["розвязки з математики", "math-notebook"], ["дробова риска", "math-notebook"], ["трикутник", "math-geometry"], ["хто малює креслення", "math-geometry"], ["мапа Егейського моря", "history-greece"], ["акрополь", "history-greece"],
  ["колізей", "history-rome"], ["дороги Римської імперії", "history-rome"], ["твердість мінералів", "geo-minerals"], ["мультфільм за міфами", "lit-myths"], ["як вчити вірші", "lit-poems"],
  ["підказки до домашнього завдання", "homework"], ["прострочені завдання", "homework"], ["повторення перед контрольною роботою", "exam-prep"], ["нагороди для дитини", "points"], ["головний екран дитини", "child-screen"],
  ["меню з крапками", "parent-screen"], ["тайм-аут режиму тата", "pin"], ["чи передаємо імя дитини", "privacy"], ["резервна копія архіву", "backup"], ["чому все повільно", "db-speed"], ["супабейс індекс", "db-speed"],
  ["PR 450", "pr-450"], ["PR 45", "pr-45"], ["що робить кодекс, а що клод", "codex-split"], ["модель для картинок", "models"], ["динозаври", "pictory"], ["ведуча новин", "news"], ["Продовжимо домен для сайту", "site"],
  ["реклама книжок", "books"], ["уроки в літаку", "travel"],
];
/** Written after the rules were settled and never used to tune them. */
const FRESH: [string, string][] = [
  ["на чому зупинились з дитячим курсом про ШІ", "course-kids"], ["реєстрація дітей", "course-kids"], ["модуль безкоштовно", "course-price"], ["чоловічий голос", "voice-pick"], ["як зменшити вартість озвучення", "voice-cost"],
  ["назви роликів без номерів", "yt-growth"], ["скільки шортсів на тиждень", "yt-shorts"], ["клітинки в зошиті", "math-notebook"], ["кути", "math-geometry"], ["фотографії акрополя", "history-greece"],
  ["граніт", "geo-minerals"], ["мультик про міфи", "lit-myths"], ["асоціації для віршів", "lit-poems"], ["коли показувати відповідь у домашці", "homework"], ["контрольна", "exam-prep"],
  ["бали за уроки", "points"], ["вогник", "child-screen"], ["ПІН код", "pin"], ["приватні розмови", "privacy"], ["кеш уроків", "db-speed"],
  ["коли зливати зміни", "deploy"], ["версель", "deploy"], ["джеміні картинки", "models"], ["джерела новин", "news"], ["переклад курсу англійською", "english"],
];
const rooms: CatalogItem[] = ROOMS.map(([id, title, question], i) => ({ id, title, question, state: "paused", round: 1, costUsd: 0, createdAt: "", updatedAt: `2026-12-${String((i % 28) + 1).padStart(2, "0")}T10:00:00Z` }));
const said = new Map(ROOMS.map(([id, , , texts]) => [id, texts.map(text => ({ text }))]));
const find = (q: string) => searchRooms(rooms, q, said);
const ids = (q: string) => find(q).items.map(i => i.id);

it("puts the right discussion among the first five for at least 45 of 50 questions", () => {
  expect(QUESTIONS).toHaveLength(50);
  const missed = QUESTIONS.filter(([q, id]) => !ids(q).slice(0, 5).includes(id)).map(([q]) => q);
  const first = QUESTIONS.filter(([q, id]) => ids(q)[0] === id).length;
  if (process.env.SEARCH_REPORT) console.warn({ top5: 50 - missed.length, first, missed, notFirst: QUESTIONS.filter(([q, id]) => ids(q)[0] !== id).map(([q]) => [q, ids(q).slice(0, 5)]) });
  expect(missed.length).toBeLessThanOrEqual(5);
});
it("holds on questions the rules were not tuned on", () => {
  const missed = FRESH.filter(([q, id]) => !ids(q).slice(0, 5).includes(id)).map(([q]) => q);
  if (process.env.SEARCH_REPORT) console.warn({ fresh: FRESH.length - missed.length, of: FRESH.length, missed });
  expect(missed.length).toBeLessThanOrEqual(3);
});
it("compares numbers whole and keeps a search of signs", () => {
  expect(ids("PR 45")).toEqual(["pr-45"]);
  expect(ids("%")).toEqual([]);
  const sale = searchRooms([{ ...rooms[0]!, title: "Знижка 20%" }, { ...rooms[1]!, title: "Пам’ять агентів" }], "%");
  expect(sale.items.map(i => i.title)).toEqual(["Знижка 20%"]);
  expect(searchRooms([{ ...rooms[1]!, title: "Пам’ять агентів" }], "ПАМ'ЯТІ").close).toBe(false);
});
it("knows one slip of typing, not two", () => {
  expect(oneSlip("озвуч", "озвч")).toBe(true);
  expect(oneSlip("озвуч", "озвчу")).toBe(true);
  expect(oneSlip("озвуч", "азвич")).toBe(false);
  expect(find("динозарви")).toMatchObject({ close: true, items: [{ id: "pictory" }] });
});
it("says when nothing has every word, and finds nothing for a new subject", () => {
  expect(find("озвучення для подкасту про космос").close).toBe(false);
  expect(ids("рецепт борщу з пампушками")).toEqual([]);
  expect(find("дроби та кораблі").close).toBe(true);
});

it("keeps a question with days to those days, and says when there is nothing", () => {
  const item = (id: string, title: string, at: string): CatalogItem => ({ id, title, question: title, state: "finished", round: 0, costUsd: 0, createdAt: at, updatedAt: at });
  const list = [item("a", "Голос диктора", "2026-12-23T10:00:00Z"), item("b", "Голос для канікул", "2026-12-10T10:00:00Z"), item("c", "Сайт", "2026-12-23T12:00:00Z")];
  const said = new Map([["b", [{ kind: "comment" as const, text: "Розклад на 11 січня скласти зараз", at: "2026-12-22T10:00:00Z" }]]]);
  const ask = (q: string) => { const f = searchWithDays(list, q, said, new Date("2026-12-24T12:00:00Z"), "UTC"); return [f.items.map(i => i.id), f.when?.label ?? null, f.missed]; };
  expect(ask("вчора")).toEqual([["c", "a"], "вчора", null]);
  expect(ask("що ми обговорювали вчора про голос")).toEqual([["a"], "вчора", null]);
  expect(ask("що казали позавчора про розклад")).toEqual([["b"], "позавчора", null]);
  expect(ask("голос минулого місяця")).toEqual([["a", "b"], null, "минулого місяця"]);
  expect(ask("минулого року")).toEqual([[], null, "минулого року"]);
  expect(ask("розклад на 11 січня")).toEqual([["b"], null, null]);
  expect(ask("голос")).toEqual([["a", "b"], null, null]);
});
