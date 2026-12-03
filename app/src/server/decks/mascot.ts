import "server-only";
import sharp from "sharp";

/** D-153: «Вогник», the tutor character of the brand book (docs/brand, /mnt/project-files/brand/symbols.js).
 * Drawn as vector, so it is sharp at any size; never a human, no arms or legs, never angry or sad. */
export type MascotMood = "calm" | "wow" | "think" | "wink" | "joy";
const C = { coral: "#FF7A50", sun: "#FFC53D", teal: "#2EC4B6", lilac: "#7C6CF0", ink: "#2B2A28" };

const spark = (cx: number, cy: number, r: number, f: string) => {
  const k = r * 0.18;
  return `<path d="M${cx},${cy - r} C${cx + k},${cy - k} ${cx + k},${cy - k} ${cx + r},${cy} C${cx + k},${cy + k} ${cx + k},${cy + k} ${cx},${cy + r} C${cx - k},${cy + k} ${cx - k},${cy + k} ${cx - r},${cy} C${cx - k},${cy - k} ${cx - k},${cy - k} ${cx},${cy - r} Z" fill="${f}"/>`;
};
const cheeks = (x: number, y: number) => `<ellipse cx="${x - 33}" cy="${y + 16}" rx="8" ry="5" fill="#FF5C8A" opacity=".45"/><ellipse cx="${x + 33}" cy="${y + 16}" rx="8" ry="5" fill="#FF5C8A" opacity=".45"/>`;
const eyes = (x: number, y: number) => `<ellipse cx="${x - 17}" cy="${y}" rx="7" ry="10" fill="${C.ink}"/><ellipse cx="${x + 17}" cy="${y}" rx="7" ry="10" fill="${C.ink}"/><circle cx="${x - 15}" cy="${y - 4}" r="2.6" fill="#fff"/><circle cx="${x + 19}" cy="${y - 4}" r="2.6" fill="#fff"/>`;
const smile = (x: number, y: number) => `<path d="M${x - 13},${y + 17} Q${x},${y + 29} ${x + 13},${y + 17}" fill="none" stroke="${C.ink}" stroke-width="5" stroke-linecap="round"/>`;
const faces: Record<MascotMood, (x: number, y: number) => string> = {
  calm: (x, y) => eyes(x, y) + smile(x, y) + cheeks(x, y),
  joy: (x, y) => `<path d="M${x - 25},${y + 2} Q${x - 17},${y - 10} ${x - 9},${y + 2} M${x + 9},${y + 2} Q${x + 17},${y - 10} ${x + 25},${y + 2}" fill="none" stroke="${C.ink}" stroke-width="5.5" stroke-linecap="round"/><path d="M${x - 16},${y + 13} Q${x},${y + 36} ${x + 16},${y + 13} Z" fill="${C.ink}"/><path d="M${x - 8},${y + 24} Q${x},${y + 30} ${x + 8},${y + 24}" fill="#FF8FA3"/>` + cheeks(x, y),
  think: (x, y) => `<ellipse cx="${x - 17}" cy="${y}" rx="7" ry="10" fill="${C.ink}"/><ellipse cx="${x + 17}" cy="${y}" rx="7" ry="10" fill="${C.ink}"/><circle cx="${x - 14}" cy="${y - 6}" r="2.6" fill="#fff"/><circle cx="${x + 20}" cy="${y - 6}" r="2.6" fill="#fff"/><path d="M${x - 6},${y + 22} L${x + 10},${y + 19}" stroke="${C.ink}" stroke-width="5" stroke-linecap="round"/>` + cheeks(x, y),
  wow: (x, y) => `<ellipse cx="${x - 18}" cy="${y - 2}" rx="8.5" ry="12" fill="${C.ink}"/><ellipse cx="${x + 18}" cy="${y - 2}" rx="8.5" ry="12" fill="${C.ink}"/><circle cx="${x - 15}" cy="${y - 7}" r="3" fill="#fff"/><circle cx="${x + 21}" cy="${y - 7}" r="3" fill="#fff"/><ellipse cx="${x}" cy="${y + 22}" rx="7" ry="8" fill="${C.ink}"/>` + cheeks(x, y),
  wink: (x, y) => `<ellipse cx="${x - 17}" cy="${y}" rx="7" ry="10" fill="${C.ink}"/><circle cx="${x - 15}" cy="${y - 4}" r="2.6" fill="#fff"/><path d="M${x + 9},${y + 1} Q${x + 17},${y - 6} ${x + 25},${y + 1}" fill="none" stroke="${C.ink}" stroke-width="5.5" stroke-linecap="round"/>` + smile(x, y) + cheeks(x, y),
};
const extras: Record<MascotMood, string> = {
  calm: spark(160, 40, 16, C.sun) + spark(178, 70, 7, C.teal),
  joy: spark(30, 60, 12, C.sun) + spark(176, 96, 9, C.teal),
  think: `<circle cx="166" cy="70" r="7" fill="${C.lilac}" opacity=".5"/><circle cx="180" cy="48" r="10" fill="${C.lilac}" opacity=".35"/>`,
  wow: spark(28, 70, 10, C.sun),
  wink: spark(176, 100, 11, C.sun),
};

export function mascotSvg(mood: MascotMood) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200"><defs><radialGradient id="g" cx="38%" cy="30%" r="80%"><stop offset="0" stop-color="${C.sun}"/><stop offset=".45" stop-color="${C.coral}"/><stop offset="1" stop-color="${C.lilac}"/></radialGradient></defs><path d="M104,14 C112,40 128,52 146,72 C162,90 168,108 168,126 A68,68 0 0 1 32,126 C32,100 46,82 62,68 C64,84 72,92 82,96 C76,70 84,40 104,14 Z" fill="url(#g)"/><ellipse cx="72" cy="104" rx="14" ry="20" fill="#fff" opacity=".28" transform="rotate(-25 72 104)"/>${faces[mood](100, 128)}${extras[mood]}</svg>`;
}

const cache = new Map<string, Buffer>();
/** A transparent PNG of the character, `px` pixels square. */
export async function mascotPng(mood: MascotMood, px = 480) {
  const key = `${mood}:${px}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const png = await sharp(Buffer.from(mascotSvg(mood)), { density: Math.round(72 * px / 200) }).resize(px, px).png().toBuffer();
  cache.set(key, png);
  return png;
}
