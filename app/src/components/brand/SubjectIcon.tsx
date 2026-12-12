import type { SubjectIconKey } from "@/lib/subject-brand";

const LABEL = { fontFamily: "var(--font-display)", fontWeight: 800 } as const;

/** White line icon for a subject (brand book v1), drawn on the subject colour. */
function Glyph({ icon }: { icon: SubjectIconKey }) {
  const line = { fill: "none", stroke: "#fff", strokeWidth: 3.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  switch (icon) {
    case "math":
      return <path d="M14 10v12M8 16h12M24 25h10M24 31h10M10 26l8 8M18 26l-8 8" {...line} />;
    case "ukrLang":
      return <text x="20" y="28" textAnchor="middle" fontSize="19" fill="#fff" style={LABEL}>Аа</text>;
    case "ukrLit":
    case "book":
      return <><path d="M20 12c-4-3-9-4-14-3v20c5-1 10 0 14 3 4-3 9-4 14-3V9c-5-1-10 0-14 3z" {...line} /><path d="M20 12v20" {...line} strokeWidth={3} /></>;
    case "worldLit":
      return <><circle cx="20" cy="20" r="12" {...line} /><path d="M8 20h24M20 8c-6 7-6 17 0 24M20 8c6 7 6 17 0 24" {...line} strokeWidth={2.5} /><path d="M27 8l2 4 4 .6-3 2.8.8 4.1-3.8-2-3.8 2 .8-4.1-3-2.8 4-.6z" fill="#fff" /></>;
    case "history":
      return <path d="M8 32h24M10 14h20L20 7zM13 15v14M20 15v14M27 15v14" {...line} />;
    case "geography":
      return <><circle cx="20" cy="20" r="12" {...line} /><path d="M12 15c4 1 5 4 3 7s1 5 4 4M24 9c-1 4 2 5 5 5M27 27c-2-2-5-1-6 1" {...line} strokeWidth={2.5} /></>;
    case "nature":
      return <><path d="M10 30C10 16 18 9 31 9c0 13-7 21-21 21z" {...line} /><path d="M10 30l13-13" {...line} /></>;
    case "english":
      return <text x="20" y="27" textAnchor="middle" fontSize="15" fill="#fff" style={LABEL}>En</text>;
    case "german":
      return <text x="20" y="27" textAnchor="middle" fontSize="15" fill="#fff" style={LABEL}>De</text>;
    case "art":
      return <><path d="M20 8c-7 0-12 5-12 11 0 5 4 7 7 6 2-1 3 1 3 3 0 2 1 4 4 4 6-1 10-7 10-13S28 8 20 8z" {...line} /><circle cx="14" cy="17" r="1.8" fill="#fff" /><circle cx="20" cy="13" r="1.8" fill="#fff" /><circle cx="26" cy="16" r="1.8" fill="#fff" /></>;
    case "tech":
      return <><circle cx="20" cy="20" r="5" {...line} /><path d="M20 7v5M20 28v5M7 20h5M28 20h5M11 11l3.5 3.5M25.5 25.5L29 29M11 29l3.5-3.5M25.5 14.5L29 11" {...line} /></>;
    case "informatics":
      return <><rect x="7" y="9" width="26" height="17" rx="3" {...line} /><path d="M15 32h10M20 26v6" {...line} /></>;
  }
}

export function SubjectIcon({ icon, color, className = "h-12 w-12" }: { icon: SubjectIconKey; color: string; className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <circle cx="20" cy="20" r="20" fill={color} />
      <g transform="translate(4 4) scale(.8)"><Glyph icon={icon} /></g>
    </svg>
  );
}
