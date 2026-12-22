import type { HubView } from "@/lib/lesson-hub";

/** Tile pictures of the approved lesson-screen mockup (decorative, no text). */
export function TileArt({ view, className }: { view: HubView; className?: string }) {
  return <svg viewBox="0 0 160 148" className={className} aria-hidden="true">{ART[view]}</svg>;
}
const ART: Record<HubView, React.ReactNode> = {
  lesson: <><rect x="10" y="22" width="142" height="100" rx="21" fill="#396bd3" /><rect x="19" y="30" width="124" height="76" rx="13" fill="#fff" /><circle cx="80" cy="68" r="26" fill="#ff805e" /><path d="M73 54L94 68 73 82Z" fill="#fff" /><path d="M28 114H130" stroke="#aacfff" strokeWidth="5" /><circle cx="75" cy="114" r="6" fill="#ffc53d" /></>,
  mission: <><rect x="36" y="14" width="102" height="121" rx="17" fill="#f59255" /><rect x="21" y="8" width="103" height="118" rx="18" fill="#fff" /><path d="M55 48q0-20 19-20t19 18q0 12-12 18-7 4-7 14" fill="none" stroke="#7350be" strokeWidth="11" strokeLinecap="round" /><circle cx="74" cy="97" r="7" fill="#7350be" /><circle cx="118" cy="106" r="27" fill="#19aa99" /><path d="M106 106l9 9 16-19" fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" /></>,
  chat: <><path d="M26 61Q25 33 54 33H126Q153 33 153 62V87Q153 108 132 110L134 135 103 111H54Q26 111 26 87Z" fill="#7961d3" /><path d="M8 35Q8 10 35 10H94Q119 10 119 35V58Q119 80 94 80H58L28 103 30 80Q8 80 8 58Z" fill="#fff" /><g fill="#7961d3"><circle cx="37" cy="46" r="6" /><circle cx="62" cy="46" r="6" /><circle cx="87" cy="46" r="6" /></g></>,
  homework: <><rect x="22" y="12" width="100" height="125" rx="15" fill="#158e89" /><rect x="32" y="8" width="92" height="120" rx="12" fill="#fff" /><path d="M47 36H103M47 56H95M47 76H85M47 96H74" stroke="#77caba" strokeWidth="7" /><g transform="rotate(32 119 73)"><rect x="109" y="14" width="22" height="94" rx="6" fill="#ff8850" /><path d="M109 106H131L120 129Z" fill="#5c4463" /><path d="M109 32H131" stroke="#ffe096" strokeWidth="8" /></g></>,
};
