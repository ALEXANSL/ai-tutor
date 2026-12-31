import type { Mouth } from "./speechMotion";

export type PortraitMood = "idle" | "listening" | "thinking" | "speaking";
export type PortraitPose = {
  opening: number; width: number; smile: number; lip: number;
  blink: number; gazeX: number; gazeY: number;
  tilt: number; lift: number; breath: number;
};

type Articulation = Pick<PortraitPose, "opening" | "width" | "lip">;
const VISEMES: Record<Mouth, Articulation> = {
  rest: { opening: 0, width: 1, lip: 0 },
  closed: { opening: 0, width: .96, lip: .55 },
  open: { opening: 1, width: .95, lip: 0 },
  round: { opening: .68, width: .73, lip: .25 },
  wide: { opening: .29, width: 1.10, lip: 0 },
  narrow: { opening: .21, width: .91, lip: 0 },
  teeth: { opening: .16, width: .99, lip: .35 },
};
export function restingPose(): PortraitPose {
  return { ...VISEMES.rest, smile: 0, blink: 0, gazeX: 0, gazeY: 0, tilt: 0, lift: 0, breath: 0 };
}
const clamp = (value: number, max = 1) => Math.max(0, Math.min(max, value));
const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, dt: number, tau: number) => b + (a - b) * Math.exp(-dt / tau);
const pulse = (elapsed: number, duration: number) =>
  smooth(elapsed / 240) * smooth((duration - elapsed) / 420);

/** A small deterministic controller; all time is supplied by the renderer.
 * Randomness is injected so the blink/gaze schedule can be tested. */
export function createPortraitMotion(random = Math.random) {
  let pose = restingPose();
  let last: number | undefined;
  let blinkAt = 0, secondBlink = false, glanceAt = 0, glanceX = 0, glanceY = 0;
  let priorMood: PortraitMood = "idle", moodAt = 0;
  function reset(now: number) {
    pose = restingPose();
    last = now;
    blinkAt = now + 2000 + random() * 4000;
    secondBlink = random() < .17;
    glanceAt = now + 900 + random() * 1300;
    glanceX = glanceY = 0;
    priorMood = "idle"; moodAt = now;
  }
  function step(now: number, mood: PortraitMood, mouth: Mouth, greetAt = -Infinity, smileAt = -Infinity) {
    if (last === undefined || now < last) reset(now);
    const dt = clamp(now - last!, 80);
    last = now;
    if (mood !== priorMood) { priorMood = mood; moodAt = now; }
    const elapsed = now - moodAt;
    const blinkTime = now - blinkAt;
    const blink = (t: number) => t < 0 || t > 190 ? 0 :
      t < 75 ? smooth(t / 75) : smooth((190 - t) / 115);
    const blinks = Math.max(blink(blinkTime), secondBlink ? blink(blinkTime - 270) : 0);
    if (blinkTime > (secondBlink ? 460 : 190)) {
      blinkAt = now + 2000 + random() * 4000;
      secondBlink = random() < .17;
    }
    if (now >= glanceAt) {
      glanceAt = now + 1200 + random() * 2300;
      glanceX = (random() - .5) * .50;
      glanceY = (random() - .5) * .25;
    }
    const smile = Math.max(mood === "idle" ? pulse(now - greetAt, 1600) : 0,
      mood === "thinking" ? 0 : pulse(now - smileAt, 1650));
    const thought = mood === "thinking" ? smooth((elapsed - 300) / 400) : 0;
    const listening = mood === "listening" ? 1 : 0;
    const nod = mood === "speaking" ? Math.sin(Math.min(elapsed / 550, 1) * Math.PI) : 0;
    const articulation = VISEMES[mood === "speaking" ? mouth : "rest"];
    const target: PortraitPose = {
      ...articulation, smile: smile * (mood === "speaking" ? .5 : 1),
      blink: blinks, gazeX: glanceX - thought * .55, gazeY: glanceY - thought * .65,
      tilt: listening * .65 - thought * .5, lift: nod * .7,
      breath: Math.sin(now / 1050) * .5,
    };
    const next = { ...pose };
    for (const key of Object.keys(target) as Array<keyof PortraitPose>) {
      // Eyelids already have a shaped envelope. Mouth accelerates quickly and
      // resolves gently when playback stops; attention and head are slower.
      const tau = key === "blink" ? 0 : key === "opening" || key === "width" || key === "lip" ? 55 :
        key === "gazeX" || key === "gazeY" ? 105 : 185;
      next[key] = tau ? lerp(pose[key], target[key], dt, tau) : target[key];
    }
    pose = next;
    return pose;
  }
  return { reset, step };
}
