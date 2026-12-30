import "server-only";
import { geoArea, geoMercator, geoPath } from "d3-geo";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import { feature, mergeArcs, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import sharp from "sharp";
import countries from "world-atlas/countries-50m.json";
import water from "./map-water.json";
import type { MapDetails } from "@/lib/lesson-slide-plan";

/**
 * ADR-051: a slide that names places gets a real map drawn by code, not a landscape
 * picture. The image has no text; the Ukrainian place names are added by the slide
 * layout next to the markers, so they stay correct and editable.
 */
export interface MapPlace { name: string; lat: number; lon: number }
/** area: the name of a coloured land; water: of a sea or a river. Neither has a marker. */
export interface MapLabel { name: string; x: number; y: number; area?: boolean; water?: boolean }

/** A map of a long stretch of land (a journey to India, the whole world) is wide and takes the slide's full width. */
const WIDE = { width: 1720, height: 700 }, WIDE_FROM = 1.6;
export const MAP_WIDTH = 1200;
export const MAP_HEIGHT = 1000;
const PADDING = 90;
/** Smallest shown area in degrees, so one city still shows its country and sea. */
const MIN_SPAN = 9;
/** Two places close together (both shores of a strait) are shown close: their names covered each other on a 9° map (2026-12-30). */
const CLOSE_SPAN = 0.9;
/** Below this width in degrees the coast comes from the detailed atlas. */
const DETAIL_SPAN = 8;

/** Mercator cannot show the poles; a place near one (the Arctic Ocean at 82°) is drawn at the edge of the
 * shown world instead of being dropped. */
const MAX_LAT = 80;
export function validPlaces(places: MapPlace[] | undefined) {
  // «Що це за місце?»: the point of a question has no name and is shown as «?» (without it the slide had no map at all).
  return (places ?? []).map(p => p.name.trim() || (!p.lat && !p.lon) ? p : { ...p, name: "?" }).filter(p => p.name.trim() && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)
    .map(p => Math.abs(p.lat) > MAX_LAT ? { ...p, lat: Math.sign(p.lat) * MAX_LAT } : p).slice(0, 10);
}

/** True when every label of a stored map lies on its picture. Maps drawn before the 2026-12-14 fix
 * could put places spread over the whole world far outside it (x = -4.4), and the slide then stopped. */
export function labelsOnMap(labels: MapLabel[] | undefined) {
  return (labels ?? []).every(l => Number.isFinite(l.x) && Number.isFinite(l.y) && l.x >= 0 && l.x <= 1 && l.y >= 0 && l.y <= 1);
}

function frame(places: { lat: number; lon: number }[]) {
  const lats = places.map(p => p.lat), lons = places.map(p => p.lon);
  let [south, north, west, east] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  // The frame never crosses the date line or the edge of the projection: a wider frame wrapped around
  // and made d3 fit a tiny strip of the world, so places landed far outside the picture (2026-12-14).
  const grow = (low: number, high: number, min: number, limit: number): [number, number] => {
    const span = Math.min(Math.max(high - low, min) * 1.35, 2 * limit);
    const middle = Math.min(Math.max((low + high) / 2, -limit + span / 2), limit - span / 2);
    return [middle - span / 2, middle + span / 2];
  };
  const spread = Math.max(north - south, east - west), least = places.length > 1 && spread > 0.02 ? Math.min(MIN_SPAN, Math.max(CLOSE_SPAN, spread * 3)) : MIN_SPAN;
  [south, north] = grow(south, north, least * 0.75, MAX_LAT + 4);
  [west, east] = grow(west, east, least, 179.9);
  return { type: "Feature" as const, properties: {}, geometry: { type: "MultiPoint" as const, coordinates: [[west, south], [east, south], [west, north], [east, north]] } };
}

type Point = [number, number];
type Atlas = Topology<{ countries: GeometryCollection<{ name: string }>; land: GeometryCollection }>;
const topology = withCrimea(countries as unknown as Atlas);
let detailed: Promise<Atlas> | undefined;
const detailedAtlas = () => detailed ??= import("world-atlas/countries-10m.json").then(m => withCrimea(m.default as unknown as Atlas));
/** Natural Earth draws Crimea as a part of Russia (de facto). In our lessons it is Ukraine, as in international law. */
function withCrimea<T extends Topology<{ countries: GeometryCollection<{ name: string }>; land: GeometryCollection }>>(atlas: T): T {
  const named = (name: string) => atlas.objects.countries.geometries.find(g => (g.properties as { name?: string } | undefined)?.name === name);
  const russia = named("Russia"), ukraine = named("Ukraine");
  if (russia?.type !== "MultiPolygon" || ukraine?.type !== "MultiPolygon") return atlas;
  const crimea = russia.arcs.filter(polygon => {
    const [lons, lats] = [0, 1].map(axis => feature(atlas, { type: "Polygon", arcs: polygon }).geometry as Polygon).map((g, axis) => g.coordinates[0]!.map(p => p[axis]!)) as [number[], number[]];
    return Math.min(...lons) > 32 && Math.max(...lons) < 37 && Math.min(...lats) > 44 && Math.max(...lats) < 46.5;
  });
  const whole = mergeArcs(atlas, [ukraine, { type: "MultiPolygon", arcs: crimea }]);
  const geometries = atlas.objects.countries.geometries.map(g => g === russia ? { ...russia, arcs: russia.arcs.filter(p => !crimea.includes(p)) } : g === ukraine ? { ...ukraine, arcs: whole.arcs } : g);
  return { ...atlas, objects: { ...atlas.objects, countries: { ...atlas.objects.countries, geometries } } };
}
const AREA_COLORS = ["#7C5CE0", "#FFB020", "#1FA79A", "#E0609A", "#7CB342", "#3D8BD9"];
const AREAS_MAX = 6;
/** The atlas shortens some names; the usual English ones are understood too. */
const ALIASES: Record<string, string> = { "united states": "united states of america", usa: "united states of america", uk: "united kingdom", "great britain": "united kingdom", "czech republic": "czechia",
  "bosnia and herzegovina": "bosnia and herz.", "north macedonia": "macedonia", "democratic republic of the congo": "dem. rep. congo", "ivory coast": "côte d'ivoire", swaziland: "eswatini", "central african republic": "central african rep.",
  "south sudan": "s. sudan", "dominican republic": "dominican rep.", "equatorial guinea": "eq. guinea", "western sahara": "w. sahara", turkiye: "turkey", "türkiye": "turkey", "republic of the congo": "congo", "east timor": "timor-leste", burma: "myanmar" };
const simple = (name: string) => name.trim().toLowerCase().replace(/^the /u, "");
function countryShape(name: string): Feature<Polygon | MultiPolygon> | undefined {
  const wanted = ALIASES[simple(name)] ?? simple(name);
  const found = topology.objects.countries.geometries.find(g => simple((g.properties as { name?: string } | undefined)?.name ?? "") === wanted);
  return found ? feature(topology, found) as unknown as Feature<Polygon | MultiPolygon> : undefined;
}
const ringSize = (ring: Point[]) => Math.abs(ring.reduce((sum, [x, y], i) => { const [nx, ny] = ring[(i + 1) % ring.length]!; return sum + x * ny - nx * y; }, 0)) / 2;
/** The mainland of a country: far islands and colonies are coloured too, but do not set the frame or the name's place. */
function mainland(shape: Feature<Polygon | MultiPolygon>): Point[] {
  const g = shape.geometry;
  const rings = g.type === "Polygon" ? [g.coordinates[0]!] : g.coordinates.map(p => p[0]!);
  return (rings as Point[][]).sort((a, b) => ringSize(b) - ringSize(a))[0] ?? [];
}
/** frame: every land of the area, so that none is cut off; ring: the largest one, where the name stands. */
interface Area { name: string; shapes: Feature<Polygon | MultiPolygon>[]; outline: Point[]; ring: Point[]; frame: Point[] }
function drawnAreas(details: MapDetails | undefined): Area[] {
  return (details?.areas ?? []).flatMap(area => {
    const shapes = area.countries.flatMap(name => { const shape = countryShape(name); return shape ? [shape] : []; });
    const outline = area.outline.filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= MAX_LAT && Math.abs(p.lon) <= 180).slice(0, 60).map((p): Point => [p.lon, p.lat]);
    const drawn = outline.length >= 3 ? untangled(outline) : [];
    if (!area.name.trim() || (!shapes.length && !drawn.length)) return [];
    const rings = [drawn, ...shapes.map(mainland)].sort((a, b) => ringSize(b) - ringSize(a));
    return [{ name: area.name.trim(), shapes, outline: drawn, ring: rings[0]!, frame: rings.flat() }];
  }).slice(0, AREAS_MAX);
}
/** An outline that crosses itself (its points came in a mixed order) left the middle of the land uncoloured: its points are put in order around the middle. */
function untangled(ring: Point[]): Point[] {
  const side = (a: Point, b: Point, p: Point) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  const crosses = ring.some((a, i) => { const b = ring[(i + 1) % ring.length]!; return ring.some((c, j) => { const d = ring[(j + 1) % ring.length]!; return j > i + 1 && (j + 1) % ring.length !== i && side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0; }); });
  if (!crosses) return ring;
  const x = ring.reduce((sum, p) => sum + p[0], 0) / ring.length, y = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
  return [...ring].sort((a, b) => Math.atan2(a[1] - y, a[0] - x) - Math.atan2(b[1] - y, b[0] - x));
}
/** Something can be drawn: named places or at least one land that is known. */
export const hasMap = (places: MapPlace[] | undefined, details?: MapDetails) => validPlaces(places).length > 0 || drawnAreas(details).length > 0;

/** A soft closed line through the outline's points (the model gives a dozen of them, not a real border). */
function softRing(points: Point[]) {
  const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], text = (p: Point) => p.map(n => n.toFixed(1)).join(" ");
  return `M${text(middle(points.at(-1)!, points[0]!))}` + points.map((p, i) => `Q${text(p)} ${text(middle(p, points[(i + 1) % points.length]!))}`).join("") + "Z";
}
function centre(ring: Point[]): Point {
  let area = 0, x = 0, y = 0;
  ring.forEach(([ax, ay], i) => { const [bx, by] = ring[(i + 1) % ring.length]!, cross = ax * by - bx * ay; area += cross; x += (ax + bx) * cross; y += (ay + by) * cross; });
  return Math.abs(area) < 1e-6 ? ring[0]! : [x / (3 * area), y / (3 * area)];
}
/** Inside the drawn shape, also when the outline crosses itself (its centroid then lay far outside the map). */
function inside(ring: Point[], [x, y]: Point) {
  let turns = 0;
  ring.forEach(([ax, ay], i) => { const [bx, by] = ring[(i + 1) % ring.length]!, side = (bx - ax) * (y - ay) - (x - ax) * (by - ay); if (ay <= y ? by > y && side > 0 : by <= y && side < 0) turns += ay <= y ? 1 : -1; });
  return turns !== 0;
}
/** The candidate farthest from the names already on the map and from the picture's edges. */
function roomiest(candidates: Point[], taken: Point[], width: number, height: number): Point | undefined {
  const free = ([x, y]: Point) => Math.min(x, width - x, (y - 0) * 1.5, (height - y) * 1.5, 260, ...taken.map(p => Math.hypot(p[0] - x, (p[1] - y) * 1.6)));
  let best: Point | undefined, most = 30;
  for (const point of candidates) { const room = free(point); if (room > most) { most = room; best = point; } }
  return best;
}
function grid(ring: Point[], width: number, height: number): Point[] {
  const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]), from: Point = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys))], to: Point = [Math.min(width, Math.max(...xs)), Math.min(height, Math.max(...ys))];
  const step = (axis: 0 | 1) => (to[axis] - from[axis]) / 30;
  if (step(0) <= 0 || step(1) <= 0) return [];
  return Array.from({ length: 31 * 31 }, (_, i): Point => [from[0] + (i % 31) * step(0), from[1] + Math.floor(i / 31) * step(1)]).filter(p => inside(ring, p));
}

const plainName = (name: string) => name.trim().toLowerCase().replace(/[’'ʼ`]/gu, "'").replace(/^(?:річка|р\.|ріка)\s+/u, "").replace(/\s+\((?:річка|море)\)$/u, "");
/** A land, a state or mountains have the same name: it is the river only when the slide says so. */
const TWO_MEANINGS = new Set(["колорадо", "урал", "міссурі", "міссісіпі", "юкон", "конго", "нігер", "парана", "амазонка"]);
const riverNamed = (name: string) => TWO_MEANINGS.has(name.trim().toLowerCase()) ? [] : water.rivers.filter(r => "n" in r && plainName(r.n!) === plainName(name));
/** A sea, a bay or a strait without its shape in the atlas: its name stands in the water, without a town's marker. */
const isWater = (name: string) => /(?:^|\s)(?:море|океан|затока|протока|озеро)(?:\s|$)|^(?:геллеспонт|дарданелли|босфор|ла-манш)$/iu.test(name.trim());

/** «Аляска» is a gulf in the atlas and a land on the slide: only a name that says it is water is looked up. */
const seaNamed = (name: string) => isWater(name) ? water.seas.find(s => plainName(s.n) === plainName(name)) : undefined;

/** Arrows from place to place; each stops short of the next marker. */
function routeLines(points: Point[]) {
  return points.slice(1).map((to, i) => {
    const from = points[i]!, dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy);
    if (length < 40) return "";
    const ux = dx / length, uy = dy / length, end: Point = [to[0] - ux * 22, to[1] - uy * 22], neck: Point = [end[0] - ux * 20, end[1] - uy * 20];
    const line = `x1="${from[0].toFixed(1)}" y1="${from[1].toFixed(1)}" x2="${neck[0].toFixed(1)}" y2="${neck[1].toFixed(1)}"`;
    const head = [end, [neck[0] - uy * 13, neck[1] + ux * 13], [neck[0] + uy * 13, neck[1] - ux * 13]].map(p => (p as Point).map(n => n.toFixed(1)).join(",")).join(" ");
    return `<line ${line} stroke="#FFFFFF" stroke-width="13" stroke-linecap="round"/><line ${line} stroke="#C2371B" stroke-width="7" stroke-linecap="round"/><polygon points="${head}" fill="#C2371B" stroke="#FFFFFF" stroke-width="2"/>`;
  }).join("");
}

/** Renders the map as a JPEG and returns where each place lands (0–1 of width and height). */
export async function renderPlaceMap(input: MapPlace[], details?: MapDetails): Promise<{ bytes: Buffer; labels: MapLabel[] }> {
  const areas = drawnAreas(details), valid = validPlaces(input), route = !!details?.route && valid.length > 1;
  // A land that is coloured and named needs no second marker with the same name.
  const places = route ? valid : valid.filter(p => !areas.some(a => plainName(a.name) === plainName(p.name)));
  if (!places.length && !areas.length) throw new Error("Немає місць для карти.");
  const shown = frame([...valid, ...areas.flatMap(a => a.frame.map(([lon, lat]) => ({ lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)), lon })))]);
  const corners = shown.geometry.coordinates.map(p => geoMercator()(p as Point)!), spread = (axis: 0 | 1) => Math.max(...corners.map(c => c[axis])) - Math.min(...corners.map(c => c[axis]));
  const { width, height } = spread(0) / spread(1) >= WIDE_FROM ? WIDE : { width: MAP_WIDTH, height: MAP_HEIGHT };
  const padding = width === WIDE.width ? 30 : PADDING;
  const projection = geoMercator().fitExtent([[padding, padding], [width - padding, height - padding]], shown);
  // A close map makes the far coasts' coordinates too large for the drawing library: the whole picture became land.
  projection.clipExtent([[-60, -60], [width + 60, height + 60]]);
  const path = geoPath(projection);
  const span = Math.abs(shown.geometry.coordinates[1]![0]! - shown.geometry.coordinates[0]![0]!);
  const atlas = span < DETAIL_SPAN ? await detailedAtlas() : topology;
  // The detailed atlas has specks whose points run the wrong way round: each would be "the whole world except this speck".
  const shapes = feature(atlas, atlas.objects.land).features.flatMap(f => f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : f.geometry.type === "Polygon" ? [f.geometry.coordinates] : []);
  const land = path({ type: "MultiPolygon", coordinates: shapes.filter(coordinates => geoArea({ type: "Polygon", coordinates }) < 2 * Math.PI) }) ?? "";
  const borders = path(mesh(atlas, atlas.objects.countries, (a, b) => a !== b)) ?? "";
  const at = (point: Point): Point => projection(point) as Point ?? [width / 2, height / 2];
  const onMap = ([x, y]: Point) => x >= 0 && x <= width && y >= 0 && y <= height;
  const named = new Set(route ? [] : places.flatMap(p => riverNamed(p.name)));
  const taken: Point[] = places.filter(p => route || !(riverNamed(p.name).length || isWater(p.name))).map(p => at([p.lon, p.lat]));
  const labels: MapLabel[] = places.map((place, i) => {
    // A river is a line and a sea a surface: the name stands on it where there is room, not at a guessed point.
    if (!route) {
      const river = riverNamed(place.name), sea = seaNamed(place.name);
      const spots = river.length ? river.flatMap(r => r.l.flatMap(line => line.map(p => at(p as Point)))) : sea ? sea.p.flatMap(ring => grid(ring.map(p => at(p as Point)), width, height)) : [];
      const spot = roomiest(spots.filter(onMap), taken, width, height) ?? (isWater(place.name) ? at([place.lon, place.lat]) : undefined);
      if (spot) { taken.push(spot); return { name: place.name.trim().slice(0, 40), x: spot[0] / width, y: spot[1] / height, water: true }; }
    }
    const [x, y] = projection([place.lon, place.lat]) ?? [width / 2, height / 2];
    // The order of a journey is on the map itself.
    const name = place.name.trim();
    return { name: (route && !/^\d/u.test(name) ? `${i + 1}. ${name}` : name).slice(0, 40), x: x / width, y: y / height };
  });
  const markers = labels.filter(l => !l.water).map(l => `<circle cx="${(l.x * width).toFixed(1)}" cy="${(l.y * height).toFixed(1)}" r="13" fill="#FF7A50" stroke="#FFFFFF" stroke-width="5"/>`).join("");
  const lands = areas.map((area, i) => {
    const color = AREA_COLORS[i % AREA_COLORS.length]!, d = [...area.shapes.map(shape => path(shape) ?? ""), area.outline.length ? softRing(area.outline.map(at)) : ""].join("");
    return `<path d="${d}" fill="${color}" fill-opacity="0.55" stroke="${color}" stroke-width="4" stroke-linejoin="round"/>`;
  }).join("");
  const areaLabels: MapLabel[] = areas.map(area => {
    const ring = area.ring.map(at), middle = centre(ring);
    const [x, y] = inside(ring, middle) && onMap(middle) && taken.every(p => Math.hypot(p[0] - middle[0], p[1] - middle[1]) > 90) ? middle : roomiest(grid(ring, width, height), taken, width, height) ?? middle;
    taken.push([x, y]);
    return { name: area.name.slice(0, 40), x: Math.min(1, Math.max(0, x / width)), y: Math.min(1, Math.max(0, y / height)), area: true };
  });
  const rank = span > 70 ? 2 : span > 30 ? 4 : 6;
  const line = (points: number[][]) => { const [first, ...rest] = points.map(p => at(p as Point)); return first && [first, ...rest].some(onMap) && [first, ...rest].every(p => Math.max(Math.abs(p[0]), Math.abs(p[1])) < 30_000) ? "M" + [first, ...rest].map(p => p.map(n => n.toFixed(1)).join(" ")).join("L") : ""; };
  const stream = (points: number[][]) => path({ type: "LineString", coordinates: points }) ?? "";
  const rivers = water.rivers.filter(r => !named.has(r) && r.r <= rank).flatMap(r => r.l.map(stream)).join(""), mainRivers = [...named].flatMap(r => r.l.map(stream)).join("");
  const lakes = water.lakes.map(l => { const d = line(l); return d && `${d}Z`; }).join("");
  // Today's borders would confuse a map of an old state.
  const old = areas.some(area => area.outline.length);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="100%" height="100%" fill="#BFDDE6"/>
<path d="${land}" fill="#F1E7CF" stroke="#7E9A9E" stroke-width="1.6" stroke-linejoin="round"/>
<clipPath id="land"><path d="${land}"/></clipPath>
<g clip-path="url(#land)">${lands}</g>
<path d="${rivers}" fill="none" stroke="#7FB4CC" stroke-width="2.2" stroke-linejoin="round"/>
<path d="${mainRivers}" fill="none" stroke="#2C7FB0" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/>
<path d="${lakes}" fill="#BFDDE6" stroke="#7E9A9E" stroke-width="1.2"/>
<path d="${borders}" fill="none" stroke="#B8A98A" stroke-width="1.2" stroke-dasharray="5 4"${old ? ' opacity="0.45"' : ""}/>
${route ? routeLines(places.map(p => at([p.lon, p.lat]))) : ""}
${markers}
</svg>`;
  const bytes = await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
  return { bytes, labels: [...labels, ...areaLabels] };
}
