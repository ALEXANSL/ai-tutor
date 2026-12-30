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

it("shows a place without a name as a question and drops empty ones and impossible coordinates", () => {
  expect(validPlaces([{ name: "", lat: 33.27, lon: 35.2 }])).toEqual([{ name: "?", lat: 33.27, lon: 35.2 }]);
  expect(validPlaces([{ name: " ", lat: 0, lon: 0 }, { name: "X", lat: 95, lon: 0 }, { name: "Гіза", lat: 29.98, lon: 31.13 }])).toEqual([{ name: "Гіза", lat: 29.98, lon: 31.13 }]);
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

it("shows both shores of a strait close, with water between them, and names water without a town's marker (2026-12-30)", async () => {
  const { bytes, labels } = await renderPlaceMap([{ name: "Європа", lat: 40.18, lon: 26.28 }, { name: "Геллеспонт", lat: 40.2, lon: 26.4 }, { name: "Мала Азія", lat: 40.16, lon: 26.55 }]);
  expect(labels[2]!.x - labels[0]!.x).toBeGreaterThan(0.12);
  expect(labels[1]).toMatchObject({ name: "Геллеспонт", water: true });
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  let sea = 0;
  for (let i = 0; i < data.length; i += info.channels) if (Math.abs(data[i]! - 0xbf) < 6 && Math.abs(data[i + 2]! - 0xe6) < 6) sea++;
  expect(sea / (info.width * info.height)).toBeGreaterThan(0.1);
});

it("puts a river's name on its real course and a sea's in open water", async () => {
  const { labels } = await renderPlaceMap([{ name: "Єгипет", lat: 27, lon: 30 }, { name: "Ніл", lat: 27, lon: 25 }, { name: "Середземне море", lat: 31.4, lon: 29.6 }, { name: "Александрія", lat: 31.2, lon: 29.92 }]);
  expect(labels.map(l => !!l.water)).toEqual([false, true, true, false]);
  expect(labels[1]!.x).toBeGreaterThan(labels[0]!.x);
  expect(labels[2]!.y).toBeLessThan(labels[3]!.y - 0.05);
});

it("names a land once and inside it, also when its outline crosses itself", async () => {
  const outline = [[40.9, 20], [41.5, 28], [39, 39.5], [33.5, 46.5], [27, 52.5], [29.5, 66], [35.5, 71.8], [38.8, 58], [34.5, 35], [25.2, 32], [31.2, 26], [36, 22]].map(([lat, lon]) => ({ lat: lat!, lon: lon! }));
  const { labels } = await renderPlaceMap([{ name: "Держава Александра", lat: 33, lon: 50 }, { name: "Пелла", lat: 40.76, lon: 22.52 }], { route: false, areas: [{ name: "Держава Александра", countries: [], outline }] });
  expect(labels.map(l => l.name)).toEqual(["Пелла", "Держава Александра"]);
  expect(labels[1]!.x).toBeGreaterThan(0.2); expect(labels[1]!.x).toBeLessThan(0.8); expect(labels[1]!.y).toBeLessThan(0.8);
});

it("keeps a land's marker when a river or a gulf has the same name", async () => {
  const { labels } = await renderPlaceMap([{ name: "Аляска", lat: 64, lon: -152 }, { name: "Колорадо", lat: 39, lon: -105.5 }, { name: "річка Колорадо", lat: 36, lon: -113 }]);
  expect(labels.map(l => !!l.water)).toEqual([false, false, true]);
});
