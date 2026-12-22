import type { AudioCard, LibraryBook, LibrarySettings } from "./audiobooks";

export const shelves = {
  textbook: { label: "Підручники", icon: "📚", color: "bg-sky-100 text-sky-950" },
  book: { label: "Книжки", icon: "📖", color: "bg-amber-100 text-amber-950" },
  presentation: { label: "Презентації", icon: "🎞️", color: "bg-violet-100 text-violet-950" },
  file: { label: "Інші файли", icon: "📂", color: "bg-emerald-100 text-emerald-950" },
};
export type Shelf = keyof typeof shelves;
export interface LibraryDeck { id: string; title: string; subject: string }
export interface LibrarySource {
  title: string | null; name: string; format: string; kind?: string; grade?: number | null;
  subject?: { name_uk: string } | null;
}

const aliases = [
  ["Математика", "matematyka|matematika|математика"], ["Історія", "istoriya|istoriia|історія"],
  ["Українська мова", "ukrmova|українська мова|укрмова"], ["Українська література", "ukrlit|укрліт|українська література"],
  ["Зарубіжна література", "zarlit|зарліт|зарубіжна література"], ["Географія", "geografiya|heohrafiia|географія"],
  ["Інформатика", "informatyka|informatika|інформатика"], ["Англійська мова", "angliyska|англійська мова"],
] as const;
const gradePattern = /(?:^|\s)(1[0-2]|[1-9])\s*(?:klas{1,2}|клас)(?=\s|$)/iu;

export function cleanLabel(value: string) {
  const clean = value.trim().replace(/\.(pdf|epub|pptx?|docx?|xlsx?|txt|md|indd|odp|png|jpe?g)(?=$|\s+—)/giu, "")
    .replace(/\s*\(\d+\)\s*$/u, "").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  if (!clean || /^(?:readme|upload|scan|file|документ|image|img|untitled|document|microsoft word)?[\s\d().-]*$/iu.test(clean)
    || /^[a-f0-9-]{16,}$/iu.test(clean)) return "";
  return clean.charAt(0).toLocaleUpperCase("uk") + clean.slice(1);
}

export function libraryLabel(row: LibrarySource, settings: Pick<LibrarySettings, "displayTitle" | "shelf">) {
  const raw = row.title && cleanLabel(row.title) ? row.title.trim() : row.name;
  const words = (raw + " " + row.name).replace(/[_.()-]+/g, " ");
  const grade = row.grade || Number(gradePattern.exec(words)?.[1]) || null;
  const subject = row.subject?.name_uk || aliases.find(([, forms]) => new RegExp("(?:^|\\s)(?:" + forms + ")(?=\\s|$)", "iu").test(words))?.[0] || "";
  const shelf: Shelf = settings.shelf || (row.kind === "textbook" ? "textbook"
    : ["literary_work", "popular_science", "reference"].includes(row.kind ?? "") || row.format === "epub" ? "book"
    : /^(pptx?|odp)$/i.test(row.format) || /\.(?:pptx?|odp)$/i.test(row.name) || /презентаці[яї]/iu.test(words) ? "presentation"
    : grade && subject && (!row.kind || /підручник|(?:^|\s)klas{1,2}(?:\s|$)/iu.test(words)) && !/зошит|вправ|тест|контрольн/iu.test(words) && row.kind !== "test_fragment" ? "textbook" : "file");
  const title = shelf === "textbook" && /^урок\s*№?\s*\d+\.?$/iu.test(cleanLabel(raw)) ? "" : cleanLabel(raw);
  const fromFile = !title || /[_]|klas|\.pdf$|(?:^|-)\d+-клас/iu.test(raw);
  const part = /(?:частина|chastyna|part)\s*(\d+)/iu.exec(words)?.[1];
  const year = /(?:^|\s)((?:19|20)\d{2})(?=\s|$)/u.exec(words)?.[1];
  const fallback = { textbook: "Підручник", book: "Книжка", presentation: "Презентація", file: "Навчальний матеріал" };
  const automatic = shelf === "textbook" && subject && fromFile
    ? [subject, grade && grade + " клас", part && "Частина " + part, year].filter(Boolean).join(" · ")
    : title || [fallback[shelf], subject, grade && grade + " клас"].filter(Boolean).join(" · ");
  return { title: settings.displayTitle?.trim() || automatic, shelf, subject, grade };
}

export function searchLabel(book: LibraryBook) {
  return [book.title, book.author, book.subject, book.grade && book.grade + " клас",
    book.shelf && shelves[book.shelf].label, ...book.chapters.map(c => c.title)].filter(Boolean).join(" ");
}

export function audioLabel(title: string, original: string, resolved?: string) {
  const bookTitle = resolved || cleanLabel(original) || "Аудіочитання";
  const label = original && title.startsWith(original) ? bookTitle + title.slice(original.length) : title;
  return { bookTitle, title: cleanLabel(label) || bookTitle };
}

export function childAudio(cards: AudioCard[], books: LibraryBook[]) {
  const titles = new Map(books.map(book => [book.id, book.title]));
  return cards.map(card => ({ ...card, ...audioLabel(card.title, card.bookTitle, titles.get(card.materialId)) }));
}
