import type { PortraitPose } from "./portraitPose";

type Point = { x: number; y: number };
type Warp = (point: Point) => Point;
const point = (x: number, y: number): Point => ({ x, y });
const seam = (x: number) => .524 - .155 * (x - .55) - 3 * (x - .55) ** 2;
const bell = (v: number) => Math.max(0, 1 - v * v) ** 2;
const falloff = (v: number, plateau: number) => {
  const t = Math.max(0, Math.min(1, (Math.abs(v) - plateau) / (1 - plateau)));
  return 1 - t * t * (3 - 2 * t);
};

/** Draw the original 4:5 portrait at the same square crop as the static CSS. */
function portrait(ctx: CanvasRenderingContext2D, image: CanvasImageSource) {
  ctx.drawImage(image, 0, -.075, 1, 1.25);
}

/** Affine texture mapping of one triangle of the local face mesh.
 * The tiny overlap avoids antialiasing gaps along neighbouring edges. */
function triangle(ctx: CanvasRenderingContext2D, image: CanvasImageSource,
  a: Point, b: Point, c: Point, warp: Warp, overlap: number) {
  const A = warp(a), B = warp(b), C = warp(c);
  const abx = b.x - a.x, aby = b.y - a.y, acx = c.x - a.x, acy = c.y - a.y;
  const det = abx * acy - aby * acx;
  if (!det) return;
  const ux = B.x - A.x, uy = B.y - A.y, vx = C.x - A.x, vy = C.y - A.y;
  const m11 = (ux * acy - vx * aby) / det, m12 = (uy * acy - vy * aby) / det;
  const m21 = (vx * abx - ux * acx) / det, m22 = (vy * abx - uy * acx) / det;
  const center = point((A.x + B.x + C.x) / 3, (A.y + B.y + C.y) / 3);
  const expand = (p: Point) => {
    const length = Math.hypot(p.x - center.x, p.y - center.y);
    const scale = length ? overlap / length : 0;
    return point(p.x + (p.x - center.x) * scale, p.y + (p.y - center.y) * scale);
  };
  const aa = expand(A), bb = expand(B), cc = expand(C);
  ctx.save();
  ctx.beginPath(); ctx.moveTo(aa.x, aa.y); ctx.lineTo(bb.x, bb.y); ctx.lineTo(cc.x, cc.y);
  ctx.closePath(); ctx.clip();
  ctx.transform(m11, m12, m21, m22, A.x - m11 * a.x - m21 * a.y, A.y - m12 * a.x - m22 * a.y);
  portrait(ctx, image);
  ctx.restore();
}

function grid(ctx: CanvasRenderingContext2D, image: CanvasImageSource, xs: number[], ys: number[],
  locate: (x: number, y: number) => Point, warp: Warp, overlap: number) {
  for (let j = 0; j < ys.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      const a = locate(xs[i]!, ys[j]!), b = locate(xs[i + 1]!, ys[j]!);
      const c = locate(xs[i]!, ys[j + 1]!), d = locate(xs[i + 1]!, ys[j + 1]!);
      triangle(ctx, image, a, b, c, warp, overlap);
      triangle(ctx, image, b, d, c, warp, overlap);
    }
  }
}

/** Landmarks are measured on the existing fictional portrait, not a new face.
 * The outer edge of each mesh is fixed; only the local skin moves. */
function eye(ctx: CanvasRenderingContext2D, image: CanvasImageSource, exposure: CanvasImageSource | null,
  x: number, y: number, sx: number, sy: number, p: PortraitPose, overlap: number) {
  const w = .071, h = .056;
  const xx = [-1, -.6, 0, .6, 1], yy = [-1, -.55, -.38, -.2, 0, .2, .38, .55, 1];
  const warp = (q: Point) => {
    const dx = (q.x - x) / w, dy = (q.y - y) / h;
    const weight = bell(dx) * bell(dy);
    // Collapse the central eye strip toward the lid line, keeping the skin
    // around the eye fixed. A plateau prevents the corners blinking later.
    // The reach ends below the eyebrow: a brow pulled down reads as a frown.
    const close = (exposure ? .5 : .9) * p.blink * falloff(dx, .62) * falloff(dy / .6, .3);
    return point(q.x + p.gazeX * .022 * weight * (1 - p.blink),
      q.y - dy * h * close + p.gazeY * .019 * weight * (1 - p.blink));
  };
  grid(ctx, image, xx, yy, (a, b) => point(x + a * w, y + b * h), warp, overlap);
  if (!exposure || p.blink < .15) return;
  // Finish closure with the eyelid texture from the existing closed exposure.
  // Only a small feathered eye strip is drawn, never another whole portrait.
  const amount = Math.min(1, (p.blink - .15) / .6);
  for (const [radius, opacity] of [[1, .18], [.86, .4], [.72, 1]]) {
    ctx.save(); ctx.globalAlpha = opacity! * amount;
    ctx.beginPath(); ctx.ellipse(x, y, .069 * radius!, .031 * radius!, 0, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(exposure, sx - 24, sy - 13, 48, 26, x - .074, y - .040, .148, .080);
    ctx.restore();
  }
}

function mouth(ctx: CanvasRenderingContext2D, image: CanvasImageSource,
  interior: CanvasImageSource | null, p: PortraitPose, overlap: number) {
  const xs = [.40, .46, .49, .52, .55, .58, .61, .64, .70];
  const ys = [-.10, -.035, -.012, 0, .014, .035, .07, .12];
  const warp = (q: Point) => {
    const dx = q.x - .55, dy = q.y - seam(q.x);
    const across = bell(dx / .15), vertical = bell(dy / (dy > 0 ? .12 : .10));
    const weight = across * vertical;
    const jaw = p.opening * .032 * weight * Math.max(-.23, Math.min(1, dy / .035));
    const corner = Math.min(1, Math.abs(dx) / .071);
    return point(q.x + dx * (p.width - 1 + p.smile * .12) * weight,
      q.y + jaw - p.smile * .024 * corner * weight - p.lip * .005 * Math.sign(dy) * weight);
  };
  grid(ctx, image, xs, ys, (x, y) => point(x, seam(x) + y), warp, overlap);

  // Only the inside of the existing open-mouth exposure is sampled. No second
  // face or lip/cheek overlay; the surrounding skin is the warped base image.
  if (p.opening < .045) return;
  const y = seam(.55), half = .064 * p.width;
  const raised = p.smile * .016; // the corners follow the smile of the lips
  const top = .008 * p.opening, bottom = .023 * p.opening;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(.55 - half, seam(.55 - half) - raised);
  ctx.bezierCurveTo(.55 - half * .45, y - top, .55 + half * .45, y - top, .55 + half, seam(.55 + half) - raised);
  ctx.bezierCurveTo(.55 + half * .47, y + bottom, .55 - half * .47, y + bottom, .55 - half, seam(.55 - half) - raised);
  ctx.closePath(); ctx.clip();
  ctx.fillStyle = "#401d21";
  ctx.fillRect(.55 - half, y - .025, half * 2, .065);
  if (interior) {
    // 640x800 sheet, top-right exposure: teeth and mouth cavity only.
    ctx.drawImage(interior, 480, 189, 36, 16, .55 - half, y - .014, half * 2, top + bottom + .015);
  }
  ctx.restore();
}

export function drawPortrait(ctx: CanvasRenderingContext2D, size: number, image: CanvasImageSource,
  interior: CanvasImageSource | null, p: PortraitPose) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.scale(size, size);
  // One small motion for the entire portrait, with enough overscan that no
  // blank edges can enter the circle even at the extremes.
  ctx.translate(.5, .5 + p.lift * .006 + p.breath * .004);
  ctx.rotate(p.tilt * .012);
  const scale = 1.025 + p.breath * .004;
  ctx.scale(scale, scale); ctx.translate(-.5, -.5);
  portrait(ctx, image);
  const overlap = .42 / size;
  if (Math.abs(p.gazeX) + Math.abs(p.gazeY) + p.blink > .025) {
    eye(ctx, image, interior, .414, .329, 456, 537, p, overlap);
    eye(ctx, image, interior, .602, .310, 516, 531, p, overlap);
  }
  if (p.opening + p.lip + Math.abs(p.width - 1) + p.smile > .025) {
    mouth(ctx, image, interior, p, overlap);
  }
  ctx.restore();
}
