import { uk } from "@/i18n/uk";
import { parentNav } from "./navigation";

/** Core cabinet sections (docs/04-design-system.md 11.2, mockups 10–17). */
let registered = false;

export function registerCoreNavigation(): void {
  if (registered) return;
  registered = true;
  const n = uk.parent.nav;
  // D-131: six sections; former menu items live on as tabs inside them.
  const items = [
    { key: "dashboard", label: n.dashboard, icon: "📊", href: "/parent", order: 10, color: "#3BA9FF", badge: "unread_notifications" as const, match: ["/parent/notifications"] },
    { key: "studio", label: n.studio, icon: "✨", href: "/parent/studio", order: 20, color: "#FF7A50", hint: "Новий урок за кілька кліків і готові уроки" },
    // D-169: three more studios, each its own menu item with one main action.
    { key: "course-studio", label: n.courseStudio, icon: "📘", href: "/parent/course-studio", order: 21, color: "#7C6CF0", hint: "Курс з кількох уроків на одну тему" },
    { key: "youtube-studio", label: n.youtubeStudio, icon: "▶️", href: "/parent/youtube", order: 22, color: "#E5487D", hint: "Відео на канал, плейлисти й обкладинки" },
    { key: "scenario-studio", label: n.scenarioStudio, icon: "🎬", href: "/parent/scenario-studio", order: 23, color: "#C0662E", hint: "Серії й мультфільми для відео" },
    { key: "brainstorm", label: n.brainstorm, icon: "🧠", href: "/parent/brainstorm", order: 25, color: "#FFC53D", hint: "Обговорення ідей трьома ШІ" },
    { key: "subjects", label: n.subjectsAndCourses, icon: "🎓", href: "/parent/subjects", order: 30, color: "#22A66E", hint: "Що бачить донька: предмети, курси, уроки", match: ["/parent/courses"] },
    { key: "school", label: n.school, icon: "📅", href: "/parent/school", order: 40, color: "#F2A900", hint: "Щоденник, розклад і домашні завдання" },
    { key: "books", label: n.library, icon: "📚", href: "/parent/catalog", order: 50, color: "#1FA89B", hint: "Книги, відео, аудіо й усі уроки", match: ["/parent/books", "/parent/library", "/parent/videos", "/parent/audiobooks", "/parent/audio-lessons"] },
    { key: "settings", label: n.family, icon: "⚙️", href: "/parent/settings", order: 60, color: "#6B7280", hint: "Профіль, розмови, бюджет і PIN", match: ["/parent/child", "/parent/conversations", "/parent/budget"] },
  ];
  for (const item of items) parentNav.register({ ...item, status: "active" });
  // D-130: inactive "coming soon" placeholders were removed; a future module
  // registers its own item here (parentNav / childTiles) when it ships.
}
