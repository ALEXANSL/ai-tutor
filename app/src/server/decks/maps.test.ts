import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import sharp from "sharp";
import { hasMap, labelsOnMap, renderPlaceMap, validPlaces } from "./maps";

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

it("draws the way in order and coloured lands, wide for a long journey (D-265)", async () => {
  const journey = [{ name: "Пелла", lat: 40.76, lon: 22.52 }, { name: "Вавилон", lat: 32.54, lon: 44.42 }, { name: "Гідасп", lat: 32.8, lon: 73.6 }];
  const outline = [[42, 20], [41, 41], [41, 70], [26, 69], [31, 37], [24, 31]].map(([lat, lon]) => ({ lat: lat!, lon: lon! }));
  const plain = await renderPlaceMap(journey), drawn = await renderPlaceMap(journey, { route: true, areas: [{ name: "Імперія Александра", countries: [], outline }] });
  expect(drawn.labels.map(l => l.name)).toEqual(["1. Пелла", "2. Вавилон", "3. Гідасп", "Імперія Александра"]);
  expect(drawn.labels.at(-1)).toMatchObject({ area: true });
  expect(plain.labels.map(l => l.name)).toEqual(["Пелла", "Вавилон", "Гідасп"]);
  const { width, height } = await sharp(drawn.bytes).metadata();
  expect(width! / height!).toBeGreaterThan(2);
  expect(labelsOnMap(drawn.labels)).toBe(true);
});

it("colours today's countries by name and leaves out a land it does not know", async () => {
  const details = { route: false, areas: [{ name: "Україна", countries: ["Ukraine"], outline: [] }, { name: "Атлантида", countries: ["Atlantis"], outline: [] }] };
  expect(hasMap([], details)).toBe(true);
  expect(hasMap([], { route: false, areas: details.areas.slice(1) })).toBe(false);
  const { bytes, labels } = await renderPlaceMap([{ name: "Сімферополь", lat: 44.95, lon: 34.1 }, { name: "Київ", lat: 50.45, lon: 30.52 }, { name: "Донецьк", lat: 48, lon: 37.8 }], details);
  expect(labels.map(l => l.name)).toEqual(["Сімферополь", "Київ", "Донецьк", "Україна"]);
  // Crimea has the colour of Ukraine, as in international law (the atlas gives it to Russia).
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  const colour = (l: { x: number; y: number }) => { const at = (Math.round(l.y * info.height) * info.width + Math.round(l.x * info.width) + 30) * info.channels; return [...data.subarray(at, at + 3)]; };
  const [crimea, donetsk] = [colour(labels[0]!), colour({ ...labels[2]!, x: labels[2]!.x - 60 / info.width })];
  crimea.forEach((value, i) => expect(Math.abs(value - donetsk[i]!)).toBeLessThan(12));
});
