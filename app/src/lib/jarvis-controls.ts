// Only exact local commands. Never infer a URL or run a model/tool from this panel.
/** Words that may stand next to «канали» in the name of a screen. Anything else in the phrase means another request. */
const beside = "(?: (?:та|і|й|на|у|в|з|про|нашого|наших|моїх|усіх|всіх|відео|шортсів|дитячого|дорослого|канал[уаиів]*|каналах|youtube|ют[ую]б[уа]?|статистик[ауи]|аналітик[ауи]|показники|перегляди|підписників|завантажен(?:ня|ь)|публікаці[йюї]))*";

/**
 * The one list of what Mia can open and explain. A new section gets its line here: jarvis-controls.test.ts fails when
 * a menu section is missing from the list or a page no longer exists. `topic` are its other names in an «open» or «where» phrase.
 */
export const destinations: { label: string; href: string; names: string[]; about: string; topic?: RegExp }[] = [
  { label: "Огляд", href: "/parent", names: ["головна", "головну", "додому"], about: "Тут видно, що потребує твоєї уваги й що зараз у роботі." },
  { label: "YouTube", href: "/parent/youtube", names: ["ютуб", "ютюб", "ю туб", "youtube студію"], about: "Тут черга завантажень, шортси, плейлисти й обкладинки.",
    topic: new RegExp("^(?:черг[ауи]|завантаження|публікації)" + beside + "$", "u") },
  { label: "Центр росту YouTube", href: "/parent/youtube-growth", names: ["центр росту", "ріст youtube", "ріст ютуб"], about: "Тут перегляди, підписники, найкращі відео й джерела глядачів за вибраний період.",
    topic: new RegExp("^(?:статистик[ауи]|аналітик[ауи]|показники|перегляди|підписників|звіт (?=.*(?:канал|youtube|ют[ую]б)))" + beside + "$", "u") },
  { label: "Уроки", href: "/parent/studio", names: ["студію уроків", "майстерню уроків"], about: "Тут створюють уроки й видно, які вже готові." },
  { label: "Курси", href: "/parent/course-studio", names: ["студію курсів", "майстерню курсів"], about: "Тут складають курс із кількох уроків на одну тему." },
  { label: "Сценарії", href: "/parent/scenario-studio", names: ["студію сценаріїв"], about: "Тут готують серії й мультфільми для відео." },
  { label: "Обговорення", href: "/parent/brainstorm", names: ["діалоги", "мозковий штурм"], about: "Тут ідеї обговорюють три ШІ." },
  { label: "Бібліотека", href: "/parent/catalog", names: ["бібліотеку", "каталог"], about: "Тут книги, відео, аудіо й усі уроки." },
  { label: "Майстерня агентів", href: "/parent/agent-lab", names: ["майстерню агентів", "агентів", "скіли", "команду маркетологів курсів"], about: "Тут у демо створюють агентів і скіли, навчають на прикладах та оцінюють теми курсів." },
  { label: "Школа", href: "/parent/school", names: ["школу", "розклад", "єдину школу"], about: "Тут щоденник, розклад і домашні завдання." },
  { label: "Предмети", href: "/parent/subjects", names: ["предмети й курси"], about: "Тут предмети, курси й уроки, які бачить дитина." },
  { label: "Налаштування", href: "/parent/settings", names: ["параметри"], about: "Тут профіль, розмови, бюджет і PIN." },
];

const controls = [
  { label: "Темна тема", action: "dark", names: ["увімкни темну тему"] },
  { label: "Світла тема", action: "light", names: ["увімкни світлу тему"] },
  { label: "Вгору", action: "top", names: ["нагору", "на початок сторінки"] },
  { label: "Вниз", action: "bottom", names: ["донизу", "в кінець сторінки"] },
] as const;
export const commands = [...destinations, ...controls];

function clean(text: string) {
  return text.toLocaleLowerCase("uk").trim().replace(/[.!?]+$/u, "").replace(/\s+/gu, " ");
}

function withoutName(text: string, name: string) {
  const value = clean(text);
  const prefix = clean(name);
  if (prefix && (value.startsWith(prefix + ", ") || value.startsWith(prefix + " "))) {
    return value.slice(prefix.length).replace(/^,? /, "");
  }
  return value;
}

export function findCommand(text: string, name: string) {
  const value = withoutName(text, name);
  const target = value.replace(/^(?:відкрий|покажи|перейди (?:до|в|у)|перемкнись на) (?:розділ )?/u, "");
  // «Покажи статистику» asks for the numbers themselves, «відкрий статистику» asks for the screen.
  const opened = value.match(/^(?:відкрий|перейди (?:до|в|у|на)|зайди (?:до|в|у|на)) (?:розділ |екран |сторінку )?(.+)$/u)?.[1];
  const place = opened && destinations.find(item => item.topic?.test(opened));
  if (place) return place;
  return commands.find(item => {
    const phrase = "href" in item ? target : value;
    return clean(item.label) === phrase || item.names.some(alias => alias === phrase);
  });
}

/** «Де знайти …?» and «Як працює розділ …?»: the section and what it is for, instead of its contents. A first word may be any name: recognition mishears it. */
export function findPlace(text: string, name: string) {
  const value = withoutName(text, name);
  const look = "(?:знайти|шукати|подивитися|подивитись|побачити|глянути|відкрити)";
  const target = (value.match(new RegExp("^(?:\\p{L}+,? )?(?:а |скажи,? |підкажи,? |покажи,? )?(?:де (?:(?:мені|я|можна|можу|тут|в нас|у нас|в застосунку) )*(?:(?:" + look + "|є|знаходиться|лежить) )?|як (?:(?:мені|я|можна|можу) )*" + look + " )(.+)$", "u"))
    ?? value.match(/^(?:а )?(?:як працює|що таке|для чого|навіщо) (?:розділ|екран|сторінка|(?=центр росту)) ?(.+)$/u))?.[1]?.replace(/^(?:розділ|екран|сторінку) /u, "");
  if (!target) return;
  return destinations.find(item => clean(item.label) === target || item.names.includes(target) || item.topic?.test(target));
}

/** The screen behind an answer about the channels, offered when the talk goes in a circle. */
export const screenFor = (focus: string) =>
  destinations.find(item => item.href === (focus === "uploads" ? "/parent/youtube" : "/parent/youtube-growth"))!;
