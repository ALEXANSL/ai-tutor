export function noteFrom(text: string) {
  const numbers = ["нуль", "один", "два", "три", "чотири", "п'ять", "шість", "сім", "вісім", "дев'ять", "десять"];
  const normalized = text.replace(/^(.*?(?:уроку|серії|сценарію)\s+(?:номер\s+)?)([а-яіїєґ’ʼ']+)(?=[,: —-])/iu,
    (full, prefix, word) => {
      const n = numbers.indexOf(word.toLowerCase().replace(/[’ʼ]/gu, "'"));
      return n > 0 ? prefix + n : full;
    });
  const match = normalized.match(/^(?:(?:додай|запиши|залиш)\s+)?(?:коментар|зауваження|побажання)\s+до\s+(уроку|сценарію|серії)(?:\s+(?:номер\s+)?(\d+))?\s*[:,—-]?\s+(.+)$/iu);
  if (!match) return null;
  return { field: match[1]!.toLowerCase() === "уроку" ? "data-mia-lesson" : "data-mia-episode",
    number: match[2], text: match[3]!.trim() };
}

// Only explicitly marked fields in the current editor. Never submit the form.
export function appendNote(note: NonNullable<ReturnType<typeof noteFrom>>) {
  const fields = Array.from(document.querySelectorAll<HTMLTextAreaElement>("textarea[" + note.field + "]"))
    .filter(el => !el.matches(":disabled") && !el.readOnly && (!note.number || el.getAttribute(note.field) === note.number));
  if (fields.length > 1) return "Уточни номер серії та повтори коментар.";
  const field = fields[0];
  if (!field) return "Не бачу відповідного поля. Відкрий потрібний урок або сценарій.";
  const value = (field.value ? field.value + "\n" : "") + note.text;
  if (field.maxLength >= 0 && value.length > field.maxLength) return "Коментар не поміститься. Спробуй коротше.";
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  if (!setter) return "Не вдалося заповнити поле.";
  for (let parent = field.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  setter.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.scrollIntoView?.({ block: "center" });
  return "Додала коментар у поле. Щоб зберегти зміни, натисни «Зберегти».";
}
