/**
 * «Вогник» — the AI-TUTOR mascot and logo mark (brand book v1, docs/brand/brand-book.md).
 * Pure SVG, no text inside, so it stays sharp from a 44px avatar to a 2560px banner.
 * Moods map to the tutor's states: calm (default), wow (fact), think (question),
 * wink (hint), joy (success).
 */
import { useId } from "react";

export type VohnykMood = "calm" | "wow" | "think" | "wink" | "joy";

const INK = "#2B2A28";
const SUN = "#FFC53D";
const TEAL = "#2EC4B6";

function spark(cx: number, cy: number, r: number, fill: string) {
  const k = r * 0.18;
  return `M${cx},${cy - r} C${cx + k},${cy - k} ${cx + k},${cy - k} ${cx + r},${cy} C${cx + k},${cy + k} ${cx + k},${cy + k} ${cx},${cy + r} C${cx - k},${cy + k} ${cx - k},${cy + k} ${cx - r},${cy} C${cx - k},${cy - k} ${cx - k},${cy - k} ${cx},${cy - r} Z|${fill}`;
}

function Spark({ d }: { d: string }) {
  const [path, fill] = d.split("|");
  return <path d={path} fill={fill} />;
}

function Eye({ x, y, lookUp = false }: { x: number; y: number; lookUp?: boolean }) {
  return (
    <>
      <ellipse cx={x} cy={y} rx={7} ry={10} fill={INK} />
      <circle cx={x + 2 + (lookUp ? 1 : 0)} cy={y - (lookUp ? 6 : 4)} r={2.6} fill="#fff" />
    </>
  );
}

function Face({ mood }: { mood: VohnykMood }) {
  const x = 100;
  const y = 128;
  const cheeks = (
    <>
      <ellipse cx={x - 33} cy={y + 16} rx={8} ry={5} fill="#FF5C8A" opacity={0.45} />
      <ellipse cx={x + 33} cy={y + 16} rx={8} ry={5} fill="#FF5C8A" opacity={0.45} />
    </>
  );
  const smile = <path d={`M${x - 13},${y + 17} Q${x},${y + 29} ${x + 13},${y + 17}`} fill="none" stroke={INK} strokeWidth={5} strokeLinecap="round" />;
  switch (mood) {
    case "joy":
      return (
        <>
          <path d={`M${x - 25},${y + 2} Q${x - 17},${y - 10} ${x - 9},${y + 2} M${x + 9},${y + 2} Q${x + 17},${y - 10} ${x + 25},${y + 2}`} fill="none" stroke={INK} strokeWidth={5.5} strokeLinecap="round" />
          <path d={`M${x - 16},${y + 13} Q${x},${y + 36} ${x + 16},${y + 13} Z`} fill={INK} />
          {cheeks}
        </>
      );
    case "think":
      return (
        <>
          <Eye x={x - 17} y={y} lookUp />
          <Eye x={x + 17} y={y} lookUp />
          <path d={`M${x - 6},${y + 22} L${x + 10},${y + 19}`} stroke={INK} strokeWidth={5} strokeLinecap="round" />
          {cheeks}
        </>
      );
    case "wow":
      return (
        <>
          <Eye x={x - 18} y={y - 2} />
          <Eye x={x + 18} y={y - 2} />
          <ellipse cx={x} cy={y + 22} rx={7} ry={8} fill={INK} />
          {cheeks}
        </>
      );
    case "wink":
      return (
        <>
          <Eye x={x - 17} y={y} />
          <path d={`M${x + 9},${y + 1} Q${x + 17},${y - 6} ${x + 25},${y + 1}`} fill="none" stroke={INK} strokeWidth={5.5} strokeLinecap="round" />
          {smile}
          {cheeks}
        </>
      );
    default:
      return (
        <>
          <Eye x={x - 17} y={y} />
          <Eye x={x + 17} y={y} />
          {smile}
          {cheeks}
        </>
      );
  }
}

export function Vohnyk({ mood = "calm", sparks = true, className, title }: { mood?: VohnykMood; sparks?: boolean; className?: string; title?: string }) {
  // Own gradient id per instance: a shared id breaks every copy when the first
  // one sits in a hidden (display:none) block, e.g. the phone-only top bar.
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg viewBox="0 0 200 200" className={className} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <defs>
        <radialGradient id={`vg${id}`} cx="38%" cy="30%" r="80%">
          <stop offset="0" stopColor={SUN} />
          <stop offset=".45" stopColor="#FF7A50" />
          <stop offset="1" stopColor="#7C6CF0" />
        </radialGradient>
      </defs>
      <path d="M104,14 C112,40 128,52 146,72 C162,90 168,108 168,126 A68,68 0 0 1 32,126 C32,100 46,82 62,68 C64,84 72,92 82,96 C76,70 84,40 104,14 Z" fill={`url(#vg${id})`} />
      <ellipse cx={72} cy={104} rx={14} ry={20} fill="#fff" opacity={0.28} transform="rotate(-25 72 104)" />
      <Face mood={mood} />
      {sparks && (
        <>
          <Spark d={spark(160, 40, 16, SUN)} />
          <Spark d={spark(178, 70, 7, TEAL)} />
        </>
      )}
    </svg>
  );
}
