import type { HandbookPicture as Kind } from "@/lib/math-handbook";

/** Diagrams drawn by code (lesson-visual-style): theme colours, readable labels, meaning never by colour alone. */
const C = { blue: "var(--sky)", sun: "var(--sun)", teal: "var(--secondary)", coral: "var(--primary)", ink: "var(--text)", line: "var(--text-muted)" };
const soft = (color: string) => `color-mix(in srgb, ${color} 30%, transparent)`;

function T({ x, y, children, size = 17, anchor = "middle", color = C.ink }: { x: number; y: number; children: React.ReactNode; size?: number; anchor?: "start" | "middle" | "end"; color?: string }) {
  return <text x={x} y={y} fontSize={size} fontWeight={700} textAnchor={anchor} fill={color}>{children}</text>;
}
const L = (props: React.SVGProps<SVGLineElement>) => <line stroke={C.ink} strokeWidth={2.5} strokeLinecap="round" {...props} />;
const Arrow = ({ x, y, up = false }: { x: number; y: number; up?: boolean }) => <path d={up ? `M${x - 6},${y + 10} L${x},${y} L${x + 6},${y + 10}` : `M${x - 10},${y - 6} L${x},${y} L${x - 10},${y + 6}`} fill="none" stroke={C.ink} strokeWidth={2.5} strokeLinecap="round" />;
const polar = (cx: number, cy: number, r: number, deg: number) => [cx + r * Math.cos((deg * Math.PI) / 180), cy - r * Math.sin((deg * Math.PI) / 180)] as const;
function sector(cx: number, cy: number, r: number, from: number, to: number) {
  const [x1, y1] = polar(cx, cy, r, from), [x2, y2] = polar(cx, cy, r, to);
  return `M${cx},${cy} L${x1.toFixed(2)},${y1.toFixed(2)} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 0 ${x2.toFixed(2)},${y2.toFixed(2)} Z`;
}

/** A horizontal axis from −5 to 5; 28 units per step, zero at 160. */
const nx = (n: number) => 160 + n * 28;
function Axis({ y, marks = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5] }: { y: number; marks?: number[] }) {
  return <><L x1={8} y1={y} x2={312} y2={y} /><Arrow x={312} y={y} />{marks.map(n => <g key={n}><L x1={nx(n)} y1={y - 6} x2={nx(n)} y2={y + 6} /><T x={nx(n)} y={y + 26} size={16}>{n < 0 ? `−${-n}` : n}</T></g>)}</>;
}
const Dot = ({ x, y, color = C.coral }: { x: number; y: number; color?: string }) => <circle cx={x} cy={y} r={7} fill={color} stroke={C.ink} strokeWidth={2} />;
/** An arch over the axis with a label. */
const Arch = ({ from, to, y, label, color }: { from: number; to: number; y: number; label: string; color: string }) => <><path d={`M${nx(from)},${y} Q${(nx(from) + nx(to)) / 2},${y - 62} ${nx(to)},${y}`} fill="none" stroke={color} strokeWidth={4} /><T x={(nx(from) + nx(to)) / 2} y={y - 38}>{label}</T></>;

const PICTURES: Record<Kind, { label: string; art: React.ReactNode }> = {
  table: { label: "3 рядки по 4 і 4 рядки по 3: однаково 12", art: <>
    {[0, 1, 2].map(r => [0, 1, 2, 3].map(c => <circle key={`${r}${c}`} cx={40 + c * 28} cy={40 + r * 28} r={10} fill={C.sun} />))}
    {[0, 1, 2, 3].map(r => [0, 1, 2].map(c => <circle key={`b${r}${c}`} cx={222 + c * 28} cy={26 + r * 28} r={10} fill={C.blue} />))}
    <T x={82} y={155}>3 · 4 = 12</T><T x={250} y={155}>4 · 3 = 12</T><T x={166} y={76} size={24}>=</T></> },
  decimalPlaces: { label: "Кома під комою: 3,40 + 1,25 = 4,65", art: <>
    {["3,40", "1,25", "4,65"].map((row, r) => [...row].map((ch, i) => <T key={`${r}${i}`} x={118 + i * 26} y={52 + r * 42} size={30} color={ch === "," ? C.coral : C.ink}>{ch}</T>))}
    <T x={84} y={74} size={28}>+</T><L x1={92} y1={106} x2={222} y2={106} /><rect x={131} y={22} width={26} height={122} rx={8} fill="none" stroke={C.coral} strokeWidth={2.5} strokeDasharray="6 5" /><T x={160} y={168} size={16}>кома під комою</T></> },
  fraction: { label: "Три чверті та шість восьмих однакові", art: <>
    {[4, 8].map((n, row) => Array.from({ length: n }, (_, i) => <rect key={`${n}${i}`} x={20 + i * (200 / n)} y={30 + row * 70} width={200 / n} height={44} fill={i < n * 0.75 ? soft(C.blue) : "transparent"} stroke={C.ink} strokeWidth={2} />))}
    {[["3", "4", 52], ["6", "8", 122]].map(([a, b, y]) => <g key={a}><T x={262} y={Number(y) - 8} size={20}>{a}</T><L x1={248} y1={Number(y) - 1} x2={276} y2={Number(y) - 1} /><T x={262} y={Number(y) + 19} size={20}>{b}</T></g>)}</> },
  percentGrid: { label: "Із 100 клітинок зафарбовано 20: це 20 %", art: <>
    {Array.from({ length: 100 }, (_, i) => <rect key={i} x={30 + (i % 10) * 15} y={14 + Math.floor(i / 10) * 15} width={15} height={15} fill={i < 20 ? C.sun : "transparent"} stroke={C.line} strokeWidth={1} />)}
    <T x={200} y={40} anchor="start">20 із 100</T><T x={200} y={70} anchor="start">= 20 %</T><T x={200} y={100} anchor="start">= 0,2</T></> },
  angles: { label: "Гострий, прямий і тупий кути", art: <>
    {([[20, 45, "гострий"], [125, 90, "прямий"], [255, 130, "тупий"]] as const).map(([x, deg, name]) => { const [ex, ey] = polar(x, 120, 72, deg); return <g key={name}><L x1={x} y1={120} x2={x + 56} y2={120} /><L x1={x} y1={120} x2={ex} y2={ey} />{deg === 90 ? <path d={`M${x + 16},120 V104 H${x}`} fill="none" stroke={C.coral} strokeWidth={3} /> : <path d={`M${x + 24},120 A24,24 0 0 0 ${polar(x, 120, 24, deg).join(",")}`} fill="none" stroke={C.coral} strokeWidth={3} />}<T x={x + 24} y={150} size={16}>{name}</T></g>; })}</> },
  rectangle: { label: "Прямокутник зі сторонами a і b", art: <>
    <rect x={70} y={26} width={170} height={100} fill={soft(C.blue)} stroke={C.ink} strokeWidth={3} /><T x={155} y={152} size={20}>a</T><T x={258} y={82} size={20}>b</T><T x={155} y={82}>S = a · b</T></> },
  ratioBar: { label: "Відношення 3 до 4: три частини і чотири такі самі", art: <>
    {[0, 1, 2].map(i => <rect key={i} x={30 + i * 60} y={34} width={60} height={36} fill={soft(C.sun)} stroke={C.ink} strokeWidth={2} />)}{[0, 1, 2, 3].map(i => <rect key={i} x={30 + i * 60} y={92} width={60} height={36} fill={soft(C.blue)} stroke={C.ink} strokeWidth={2} />)}
    <T x={236} y={59}>15</T><T x={296} y={117}>20</T><T x={160} y={158}>15 : 20 = 3 : 4</T></> },
  cross: { label: "У пропорції перемножують навхрест", art: <>
    <T x={100} y={58} size={28}>a</T><L x1={80} y1={84} x2={120} y2={84} /><T x={100} y={122} size={28}>b</T><T x={220} y={58} size={28}>c</T><L x1={200} y1={84} x2={240} y2={84} /><T x={220} y={122} size={28}>d</T>
    <L x1={118} y1={56} x2={202} y2={110} stroke={C.coral} strokeWidth={4} /><L x1={118} y1={110} x2={202} y2={56} stroke={C.blue} strokeWidth={4} strokeDasharray="8 7" /><circle cx={160} cy={83} r={15} fill="var(--surface)" /><T x={160} y={92} size={26}>=</T><T x={160} y={160}>a · d = b · c</T></> },
  scale: { label: "4 см на карті це 4 км насправді", art: <>
    <rect x={20} y={20} width={110} height={90} rx={8} fill={soft(C.teal)} stroke={C.ink} strokeWidth={2} /><Dot x={48} y={82} /><Dot x={104} y={46} /><L x1={54} y1={78} x2={98} y2={50} strokeDasharray="6 5" /><T x={75} y={136} size={16}>карта: 4 см</T>
    <L x1={144} y1={66} x2={184} y2={66} /><Arrow x={186} y={66} /><T x={250} y={60}>насправді</T><T x={250} y={86} size={22}>4 км</T><T x={160} y={164} size={16}>масштаб 1 : 100 000</T></> },
  circle: { label: "Коло, радіус і діаметр", art: <>
    <circle cx={110} cy={84} r={66} fill="none" stroke={C.blue} strokeWidth={5} /><L x1={44} y1={84} x2={176} y2={84} /><L x1={110} y1={84} x2={148} y2={30} stroke={C.coral} strokeWidth={4} /><Dot x={110} y={84} color={C.ink} /><T x={78} y={76}>d</T><T x={118} y={52}>r</T><T x={200} y={60} anchor="start">d = 2r</T><T x={200} y={92} anchor="start">C = πd</T></> },
  disk: { label: "Круг і його сектор", art: <>
    <circle cx={110} cy={84} r={66} fill={soft(C.blue)} stroke={C.ink} strokeWidth={3} /><path d={sector(110, 84, 66, 0, 90)} fill={C.sun} stroke={C.ink} strokeWidth={3} /><T x={136} y={64} color="#2b2a28">90°</T><T x={196} y={54} anchor="start">сектор</T><T x={196} y={110} anchor="start">S = πr²</T></> },
  pie: { label: "Кругова діаграма: 50 %, 25 % і 25 %", art: <>
    <path d={sector(110, 84, 66, 90, 270)} fill={soft(C.blue)} stroke={C.ink} strokeWidth={3} /><path d={sector(110, 84, 66, 0, 90)} fill={C.sun} stroke={C.ink} strokeWidth={3} /><path d={sector(110, 84, 66, 270, 360)} fill={soft(C.coral)} stroke={C.ink} strokeWidth={3} />
    <T x={78} y={90}>50 %</T><T x={138} y={62} size={16} color="#2b2a28">25 %</T><T x={138} y={118} size={16}>25 %</T><T x={194} y={64} anchor="start">25 % = 90°</T><T x={194} y={100} anchor="start">50 % = 180°</T></> },
  numberLine: { label: "Координатна пряма: ліворуч від нуля від’ємні, праворуч додатні", art: <>
    <rect x={8} y={70} width={152} height={26} fill={soft(C.blue)} /><rect x={160} y={70} width={150} height={26} fill={soft(C.sun)} /><Axis y={96} /><Dot x={nx(-3)} y={96} /><T x={nx(-3)} y={56}>A(−3)</T><T x={70} y={158} size={16}>від’ємні</T><T x={246} y={158} size={16}>додатні</T></> },
  opposite: { label: "Числа −4 і 4 на однаковій відстані від нуля", art: <><Arch from={-4} to={0} y={104} label="4" color={C.blue} /><Arch from={0} to={4} y={104} label="4" color={C.coral} /><Axis y={104} /><Dot x={nx(-4)} y={104} color={C.blue} /><Dot x={nx(4)} y={104} /></> },
  module: { label: "Модуль −4 це 4: відстань до нуля", art: <><Arch from={-4} to={0} y={104} label="4 кроки" color={C.coral} /><Axis y={104} /><Dot x={nx(-4)} y={104} /><T x={236} y={56} size={20}>|−4| = 4</T></> },
  addSigns: { label: "Від −4 сім кроків праворуч: буде 3", art: <><Arch from={-4} to={3} y={104} label="+7" color={C.coral} /><Axis y={104} /><Dot x={nx(-4)} y={104} color={C.blue} /><Dot x={nx(3)} y={104} /><T x={160} y={164}>−4 + 7 = 3</T></> },
  brackets: { label: "Множник діє на кожен доданок у дужках", art: <>
    <T x={160} y={100} size={30}>a · (b + c)</T><path d="M100,72 Q128,34 165,70" fill="none" stroke={C.coral} strokeWidth={4} /><path d="M96,72 Q150,2 218,70" fill="none" stroke={C.blue} strokeWidth={4} strokeDasharray="8 6" /><T x={160} y={146} size={22}>= ab + ac</T></> },
  balance: { label: "Рівняння як терези: роби те саме з обома частинами", art: <>
    <L x1={60} y1={60} x2={260} y2={60} strokeWidth={5} /><path d="M160,60 L136,140 H184 Z" fill={soft(C.sun)} stroke={C.ink} strokeWidth={3} />
    {[60, 260].map(x => <g key={x}><L x1={x} y1={60} x2={x - 34} y2={104} /><L x1={x} y1={60} x2={x + 34} y2={104} /><path d={`M${x - 42},104 H${x + 42} Q${x},140 ${x - 42},104 Z`} fill={soft(C.blue)} stroke={C.ink} strokeWidth={3} /></g>)}<T x={60} y={98}>3x</T><T x={260} y={98}>15</T><T x={160} y={168}>x = 5</T></> },
  perpendicular: { label: "Дві прямі перетинаються під прямим кутом", art: <><L x1={60} y1={96} x2={260} y2={96} stroke={C.blue} strokeWidth={5} /><L x1={160} y1={14} x2={160} y2={166} stroke={C.coral} strokeWidth={5} /><path d="M160,76 H180 V96" fill="none" stroke={C.ink} strokeWidth={3} /><T x={248} y={84} size={20}>a</T><T x={176} y={30} size={20}>b</T><T x={214} y={64}>90°</T></> },
  parallel: { label: "Дві паралельні прямі не перетинаються", art: <><L x1={50} y1={110} x2={230} y2={30} stroke={C.blue} strokeWidth={5} /><L x1={90} y1={150} x2={270} y2={70} stroke={C.coral} strokeWidth={5} /><T x={214} y={24} size={20}>a</T><T x={284} y={78} size={20}>b</T><T x={70} y={40}>a ∥ b</T></> },
  plane: { label: "Координатна площина з точками A(3; 2) і B(−2; 1)", art: <>
    {[-4, -3, -2, -1, 1, 2, 3, 4].map(n => <line key={n} x1={160 + n * 30} y1={14} x2={160 + n * 30} y2={166} stroke={C.line} strokeWidth={0.7} />)}{[-2, -1, 1, 2].map(n => <line key={n} x1={24} y1={92 - n * 30} x2={296} y2={92 - n * 30} stroke={C.line} strokeWidth={0.7} />)}
    <L x1={20} y1={92} x2={304} y2={92} /><Arrow x={306} y={92} /><L x1={160} y1={168} x2={160} y2={10} /><Arrow x={160} y={8} up /><T x={300} y={114}>x</T><T x={144} y={22}>y</T><T x={148} y={110} size={16}>0</T>
    <path d="M250,92 V32 H160" fill="none" stroke={C.coral} strokeWidth={2.5} strokeDasharray="6 5" /><Dot x={250} y={32} /><T x={244} y={20}>A(3; 2)</T><Dot x={100} y={62} color={C.blue} /><T x={84} y={48}>B(−2; 1)</T></> },
  graph: { label: "Графік руху: їхали, стояли, їхали", art: <>
    <L x1={44} y1={140} x2={300} y2={140} /><Arrow x={302} y={140} /><L x1={44} y1={140} x2={44} y2={16} /><Arrow x={44} y={14} up /><path d="M44,140 L120,80 H200 L270,34" fill="none" stroke={C.coral} strokeWidth={5} strokeLinejoin="round" strokeLinecap="round" /><T x={270} y={164} size={16}>час</T><T x={56} y={26} size={16} anchor="start">відстань</T><T x={160} y={104} size={16}>зупинка</T></> },
  cuboid: { label: "Прямокутний паралелепіпед з ребрами a, b, c", art: <>
    <path d="M60,60 H200 V146 H60 Z" fill={soft(C.blue)} stroke={C.ink} strokeWidth={3} /><path d="M60,60 L104,26 H244 L200,60 Z" fill={soft(C.sun)} stroke={C.ink} strokeWidth={3} /><path d="M200,60 L244,26 V112 L200,146 Z" fill={soft(C.teal)} stroke={C.ink} strokeWidth={3} /><T x={130} y={168} size={20}>a</T><T x={234} y={146} size={20}>b</T><T x={44} y={110} size={20}>c</T></> },
  net: { label: "Розгортка: шість прямокутників, протилежні рівні", art: <>
    {([[20, 62, 40, C.teal], [60, 62, 80, C.blue], [140, 62, 40, C.teal], [180, 62, 80, C.blue]] as const).map(([x, y, w, color]) => <rect key={x} x={x} y={y} width={w} height={56} fill={soft(color)} stroke={C.ink} strokeWidth={2.5} />)}<rect x={60} y={22} width={80} height={40} fill={soft(C.sun)} stroke={C.ink} strokeWidth={2.5} /><rect x={60} y={118} width={80} height={40} fill={soft(C.sun)} stroke={C.ink} strokeWidth={2.5} />
    <T x={100} y={48}>1</T><T x={100} y={144}>1</T><T x={100} y={96}>2</T><T x={220} y={96}>2</T><T x={40} y={96}>3</T><T x={160} y={96}>3</T><T x={230} y={40} size={16}>рівні грані:</T><T x={230} y={150} size={16}>1–1, 2–2, 3–3</T></> },
  chance: { label: "На кубику три парні числа з шести", art: <>
    {[1, 2, 3, 4, 5, 6].map((n, i) => <g key={n}><rect x={16 + i * 49} y={40} width={42} height={42} rx={9} fill={n % 2 ? "transparent" : C.sun} stroke={C.ink} strokeWidth={2.5} /><T x={37 + i * 49} y={68} size={20} color={n % 2 ? C.ink : "#2b2a28"}>{n}</T></g>)}<T x={160} y={118}>парних 3, усього 6</T><T x={160} y={148} size={20}>P = 3 : 6 = 0,5</T></> },
  pyramid: { label: "Чотирикутна піраміда", art: <>
    <path d="M70,130 L190,150 L250,110 L150,18 Z" fill={soft(C.sun)} /><path d="M70,130 L190,150 L150,18 Z" fill={soft(C.blue)} stroke={C.ink} strokeWidth={3} strokeLinejoin="round" /><path d="M190,150 L250,110 L150,18" fill="none" stroke={C.ink} strokeWidth={3} strokeLinejoin="round" /><path d="M70,130 L130,94 L250,110 M130,94 L150,18" fill="none" stroke={C.ink} strokeWidth={2} strokeDasharray="6 5" /><T x={194} y={26} size={16} anchor="start">вершина</T><T x={236} y={158} size={16} anchor="start">основа</T></> },
};

export function HandbookPicture({ kind, className }: { kind: Kind; className?: string }) {
  const { label, art } = PICTURES[kind];
  return <svg viewBox="0 0 320 180" className={className} role="img" aria-label={label} fontFamily="inherit">{art}</svg>;
}
