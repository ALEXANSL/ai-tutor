import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import sharp from "sharp";
import { labelsOnMap, renderPlaceMap, validPlaces } from "./maps";

it("draws a text-free map and returns where each named place lands", async () => {
  const { bytes, labels } = await renderPlaceMap([{ name: "Афіни", lat: 37.98, lon: 23.73 }, { name: "Крит", lat: 35.24, lon: 24.9 }]);
  expect((await sharp(bytes).metadata()).format).toBe("jpeg");
  expect(labels.map(l => l.name)).toEqual(["Афіни", "Крит"]);
  for (const l of labels) { expect(l.x).toBeGreaterThan(0.05); expect(l.x).toBeLessThan(0.95); expect(l.y).toBeGreaterThan(0.05); expect(l.y).toBeLessThan(0.95); }
  // Athens is north of Crete.
  expect(labels[0]!.y).toBeLessThan(labels[1]!.y);
});

it("drops places without a name or with impossible coordinates", () => {
  expect(validPlaces([{ name: " ", lat: 1, lon: 1 }, { name: "X", lat: 95, lon: 0 }, { name: "Гіза", lat: 29.98, lon: 31.13 }])).toEqual([{ name: "Гіза", lat: 29.98, lon: 31.13 }]);
});

it("keeps places spread over the whole world on the picture (2026-12-14: «Тихий океан» landed at x = -4.4)", async () => {
  const { labels } = await renderPlaceMap([{ name: "Тихий океан", lat: 0, lon: -160 }, { name: "Атлантичний океан", lat: 10, lon: -35 }, { name: "Індійський океан", lat: -20, lon: 80 }, { name: "Північний Льодовитий океан", lat: 82, lon: 0 }]);
  expect(labels).toHaveLength(4);
  expect(labelsOnMap(labels)).toBe(true);
  // West to east and north to south stay in order.
  expect(labels[0]!.x).toBeLessThan(labels[1]!.x); expect(labels[1]!.x).toBeLessThan(labels[2]!.x);
  expect(labels[3]!.y).toBeLessThan(labels[1]!.y);
});

it("finds stored maps whose places lie outside the picture", () => {
  expect(labelsOnMap([{ name: "Тихий океан", x: -4.43, y: 0.39 }])).toBe(false);
  expect(labelsOnMap([{ name: "Афіни", x: 0.5, y: 0.4 }])).toBe(true);
  expect(labelsOnMap(undefined)).toBe(true);
});
