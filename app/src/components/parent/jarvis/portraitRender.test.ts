import { createCanvas, loadImage } from "@napi-rs/canvas";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { createPortraitMotion, restingPose } from "./portraitPose";
import { drawPortrait } from "./portraitRender";

const asset = (name: string) => fileURLToPath(new URL(`../../../../public/jarvis/${name}`, import.meta.url));

it("draws the same portrait at both panel sizes with no transparent seams or cropping gaps", async () => {
  const image = await loadImage(asset("portrait.webp"));
  const sheet = await loadImage(asset("expressions.webp"));
  const control = createPortraitMotion(() => .5);
  for (const size of [96, 352]) {
    const canvas = createCanvas(size, size);
    const context = canvas.getContext("2d");
    const draw = (pose: ReturnType<typeof restingPose>, useSheet = true) => {
      // Native Canvas2D is used only in the test; the browser uses the DOM API.
      drawPortrait(context as unknown as CanvasRenderingContext2D, size,
        image as unknown as CanvasImageSource, useSheet ? sheet as unknown as CanvasImageSource : null, pose);
      return context.getImageData(0, 0, size, size).data;
    };
    const rest = draw(restingPose());
    for (const mouth of ["open", "round", "wide", "closed", "narrow", "teeth"] as const) {
      control.reset(0);
      let pose = restingPose();
      for (let t = 40; t <= 600; t += 40) pose = control.step(t, "speaking", mouth);
      const pixels = draw(pose);
      expect(pixels.some((value, i) => i % 4 === 3 && value !== 255)).toBe(false);
      expect(pixels.some((value, i) => i % 4 !== 3 && value !== rest[i])).toBe(true);
    }
    const blink = { ...restingPose(), blink: 1, tilt: .65 };
    for (const useSheet of [true, false]) {
      const pixels = draw(blink, useSheet);
      expect(pixels.some((value, i) => i % 4 === 3 && value !== 255)).toBe(false);
    }
  }
});

it("keeps the eyebrows still while the eyes close", async () => {
  const image = await loadImage(asset("portrait.webp"));
  const sheet = await loadImage(asset("expressions.webp"));
  const size = 352;
  const context = createCanvas(size, size).getContext("2d");
  const area = (blink: number, y: number, height: number) => {
    drawPortrait(context as unknown as CanvasRenderingContext2D, size, image as unknown as CanvasImageSource,
      sheet as unknown as CanvasImageSource, { ...restingPose(), blink });
    return [...context.getImageData(.34 * size, y * size, .34 * size, height * size).data];
  };
  const moved = (y: number, height: number) => {
    const open = area(0, y, height);
    return Math.max(...area(1, y, height).map((value, i) => Math.abs(value - open[i]!)));
  };
  expect(moved(.23, .03)).toBeLessThan(40);
  expect(moved(.31, .03)).toBeGreaterThan(60);
});
