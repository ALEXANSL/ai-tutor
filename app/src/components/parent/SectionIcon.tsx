/**
 * White line icon for a cabinet section, drawn on the section colour — the same
 * look as the child's subject icons (components/brand/SubjectIcon.tsx), so the
 * parent cabinet and the child home read as one product.
 */
function Glyph({ section, fallback }: { section: string; fallback: string }) {
  const line = { fill: "none", stroke: "#fff", strokeWidth: 3.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  switch (section) {
    case "dashboard":
      return <><rect x="8" y="8" width="10" height="10" rx="2" {...line} /><rect x="22" y="8" width="10" height="10" rx="2" {...line} /><rect x="8" y="22" width="10" height="10" rx="2" {...line} /><rect x="22" y="22" width="10" height="10" rx="2" {...line} /></>;
    case "studio":
      return <><path d="M18 7l2.6 7.4L28 17l-7.4 2.6L18 27l-2.6-7.4L8 17l7.4-2.6z" {...line} /><path d="M29 24l1.2 3.3 3.3 1.2-3.3 1.2L29 33l-1.2-3.3-3.3-1.2 3.3-1.2z" fill="#fff" /></>;
    case "course-studio":
      return <><path d="M9 12h15v20H9z" {...line} /><path d="M14 8h17v20" {...line} /><path d="M13 18h7M13 24h7" {...line} strokeWidth={3} /></>;
    case "youtube-studio":
      return <><rect x="6" y="10" width="28" height="20" rx="6" {...line} /><path d="M17 15v10l9-5z" fill="#fff" /></>;
    case "scenario-studio":
      return <><rect x="7" y="16" width="26" height="16" rx="2" {...line} /><path d="M7 16l25-6M13 14.5l3 4M20 12.8l3 4M27 11.2l3 4" {...line} strokeWidth={3} /></>;
    case "brainstorm":
      return <><path d="M15 26c0-3-4-5-4-10a9 9 0 0118 0c0 5-4 7-4 10z" {...line} /><path d="M16 30h8M17 34h6" {...line} /></>;
    case "dev":
      return <path d="M14 12l-8 8 8 8M26 12l8 8-8 8M22 9l-4 22" {...line} />;
    case "subjects":
      return <><path d="M4 16l16-7 16 7-16 7z" {...line} /><path d="M11 19v7c3 3 15 3 18 0v-7M34 17v8" {...line} /></>;
    case "school":
      return <><rect x="7" y="10" width="26" height="23" rx="3" {...line} /><path d="M7 17h26M14 6v7M26 6v7" {...line} /><path d="M14 24l3 3 7-6" {...line} strokeWidth={3} /></>;
    case "books":
      return <><path d="M8 9v23M14 9v23M20 11l7 21M8 32h24" {...line} /><path d="M26 9l6 21" {...line} strokeWidth={3} /></>;
    case "settings":
      return <><circle cx="20" cy="20" r="5" {...line} /><path d="M20 7v5M20 28v5M7 20h5M28 20h5M11 11l3.5 3.5M25.5 25.5L29 29M11 29l3.5-3.5M25.5 14.5L29 11" {...line} /></>;
    default:
      return <text x="20" y="27" textAnchor="middle" fontSize="18">{fallback}</text>;
  }
}

export function SectionIcon({ section, color, fallback = "•", className = "h-12 w-12" }: { section: string; color: string; fallback?: string; className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={`flex-none ${className}`} aria-hidden="true">
      <circle cx="20" cy="20" r="20" fill={color} />
      <g transform="translate(4 4) scale(.8)"><Glyph section={section} fallback={fallback} /></g>
    </svg>
  );
}
