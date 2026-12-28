// Only exact local commands. Never infer a URL or run a model/tool from this panel.
export const destinations = [
  { label: "Огляд", href: "/parent", names: ["головна", "головну", "додому"] },
  { label: "YouTube", href: "/parent/youtube", names: ["ютуб", "ютюб", "ю туб", "youtube студію"] },
  { label: "Центр росту YouTube", href: "/parent/youtube-growth", names: ["центр росту", "ріст youtube", "ріст ютуб"] },
  { label: "Уроки", href: "/parent/studio", names: ["студію уроків", "майстерню уроків"] },
  { label: "Курси", href: "/parent/course-studio", names: ["студію курсів", "майстерню курсів"] },
  { label: "Сценарії", href: "/parent/scenario-studio", names: ["студію сценаріїв"] },
  { label: "Обговорення", href: "/parent/brainstorm", names: ["діалоги", "мозковий штурм"] },
  { label: "Бібліотека", href: "/parent/catalog", names: ["бібліотеку", "каталог"] },
  { label: "Школа", href: "/parent/school", names: ["школу", "розклад", "єдину школу"] },
  { label: "Предмети", href: "/parent/subjects", names: ["предмети й курси"] },
  { label: "Налаштування", href: "/parent/settings", names: ["параметри"] },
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

export function findCommand(text: string, name: string) {
  let value = clean(text);
  const prefix = clean(name);
  if (prefix && (value.startsWith(prefix + ", ") || value.startsWith(prefix + " "))) {
    value = value.slice(prefix.length).replace(/^,? /, "");
  }
  const target = value.replace(/^(?:відкрий|покажи|перейди (?:до|в|у)|перемкнись на) (?:розділ )?/u, "");
  return commands.find(item => {
    const phrase = "href" in item ? target : value;
    return clean(item.label) === phrase || item.names.some(alias => alias === phrase);
  });
}
