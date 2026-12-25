/** a rows of b stars. The fifth row and column are set apart, so the eye counts by fives. */
export function FactPicture({ a, b, className }: { a: number; b: number; className?: string }) {
  const at = (i: number) => 14 + i * 24 + (i >= 5 ? 10 : 0);
  return (
    <svg viewBox={`0 0 ${at(b - 1) + 14} ${at(a - 1) + 14}`} className={className} role="img" aria-label={`${a} рядів по ${b}`}>
      {Array.from({ length: a }, (_, row) => Array.from({ length: b }, (_, col) => (
        <circle key={`${row}-${col}`} cx={at(col)} cy={at(row)} r={9} fill={(row < 5) === (col < 5) ? "var(--sun)" : "var(--sky)"} />
      )))}
    </svg>
  );
}
