import type { UkrCard } from "@/lib/ukr-handbook";

/** Word diagrams drawn by code, with the signs used in school: an arc for the root, a corner for the suffix. */
const line = { fill: "none", stroke: "var(--text)", strokeWidth: 3, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const T = ({ x, y, size = 17, children }: { x: number; y: number; size?: number; children: string }) => <text x={x} y={y} fontSize={size} fontWeight={700} textAnchor="middle" fill="var(--text)">{children}</text>;
const PARTS = [["при", 48, "префікс"], ["шкіль", 130, "корінь"], ["н", 202, "суфікс"], ["ий", 262, "закінчення"]] as const;
const CHAIN = ["вчити", "вчитель", "вчителька"];

export function UkrPicture({ kind, className }: { kind: NonNullable<UkrCard["picture"]>; className?: string }) {
  return (
    <svg viewBox="0 0 320 180" className={className} role="img" fontFamily="inherit" aria-label={kind === "parts" ? "Слово пришкільний: префікс при, корінь шкіль, суфікс н, закінчення ий, основа пришкільн" : "Ланцюжок: вчити, вчитель, вчителька"}>
      {kind === "parts" ? (
        <>
          <path d="M22,48 H74 V60" {...line} /><path d="M92,60 Q130,24 168,60" {...line} /><path d="M188,60 L202,38 L216,60" {...line} /><rect x={238} y={54} width={48} height={42} rx={6} {...line} />
          {PARTS.map(([text, x]) => <T key={text} x={x} y={84} size={28}>{text}</T>)}
          <path d="M24,100 V110 H218 V100" {...line} /><T x={121} y={134}>основа</T>
          <T x={48} y={30} size={16}>префікс</T><T x={130} y={24} size={16}>корінь</T><T x={204} y={28} size={16}>суфікс</T><T x={266} y={130} size={16}>закінчення</T>
        </>
      ) : CHAIN.map((word, i) => (
        <g key={word}>
          <rect x={20 + i * 30} y={12 + i * 58} width={170} height={40} rx={12} fill={`color-mix(in srgb, var(--sun) ${20 + i * 15}%, transparent)`} stroke="var(--text)" strokeWidth={2} /><T x={105 + i * 30} y={39 + i * 58} size={20}>{word}</T>
          {i > 0 && <path d={`M${90 + i * 30},${i * 58 - 5} v15 m-6,-6 l6,6 l6,-6`} {...line} />}
        </g>
      ))}
    </svg>
  );
}
