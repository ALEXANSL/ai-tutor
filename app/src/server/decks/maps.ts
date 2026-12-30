import "server-only";
import { geoMercator, geoPath } from "d3-geo";
import type { Feature, MultiPolygon, Polygon } from "geojson";
import { feature, mergeArcs, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import sharp from "sharp";
import countries from "world-atlas/countries-50m.json";
import type { MapDetails } from "@/lib/lesson-slide-plan";

/**
 * ADR-051: a slide that names places gets a real map drawn by code, not a landscape
 * picture. The image has no text; the Ukrainian place names are added by the slide
 * layout next to the markers, so they stay correct and editable.
 */
export interface MapPlace { name: string; lat: number; lon: number }
export interface MapLabel { name: string; x: number; y: number; area?: boolean }

/** A map of a long stretch of land (a journey to India, the whole world) is wide and takes the slide's full width. */
const WIDE = { width: 1720, height: 700 }, WIDE_FROM = 1.6;
export const MAP_WIDTH = 1200;
export const MAP_HEIGHT = 1000;
const PADDING = 90;
/** Smallest shown area in degrees, so one city still shows its country and sea. */
const MIN_SPAN = 9;

/** Mercator cannot show the poles; a place near one (the Arctic Ocean at 82°) is drawn at the edge of the
 * shown world instead of being dropped. */
const MAX_LAT = 80;
export function validPlaces(places: MapPlace[] | undefined) {
  return (places ?? []).filter(p => p.name.trim() && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)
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
  [south, north] = grow(south, north, MIN_SPAN * 0.75, MAX_LAT + 4);
  [west, east] = grow(west, east, MIN_SPAN, 179.9);
  return { type: "Feature" as const, properties: {}, geometry: { type: "MultiPoint" as const, coordinates: [[west, south], [east, south], [west, north], [east, north]] } };
}

type Point = [number, number];
const topology = withCrimea(countries as unknown as Topology<{ countries: GeometryCollection<{ name: string }>; land: GeometryCollection }>);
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
    const drawn = outline.length >= 3 ? outline : [];
    if (!area.name.trim() || (!shapes.length && !drawn.length)) return [];
    const rings = [drawn, ...shapes.map(mainland)].sort((a, b) => ringSize(b) - ringSize(a));
    return [{ name: area.name.trim(), shapes, outline: drawn, ring: rings[0]!, frame: rings.flat() }];
  }).slice(0, AREAS_MAX);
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
  const places = validPlaces(input), areas = drawnAreas(details);
  if (!places.length && !areas.length) throw new Error("Немає місць для карти.");
  const shown = frame([...places, ...areas.flatMap(a => a.frame.map(([lon, lat]) => ({ lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)), lon })))]);
  const corners = shown.geometry.coordinates.map(p => geoMercator()(p as Point)!), spread = (axis: 0 | 1) => Math.max(...corners.map(c => c[axis])) - Math.min(...corners.map(c => c[axis]));
  const { width, height } = spread(0) / spread(1) >= WIDE_FROM ? WIDE : { width: MAP_WIDTH, height: MAP_HEIGHT };
  const padding = width === WIDE.width ? 30 : PADDING;
  const projection = geoMercator().fitExtent([[padding, padding], [width - padding, height - padding]], shown);
  const path = geoPath(projection);
  const land = path(feature(topology, topology.objects.land)) ?? "";
  const borders = path(mesh(topology, topology.objects.countries, (a, b) => a !== b)) ?? "";
  const at = (point: Point): Point => projection(point) as Point ?? [width / 2, height / 2];
  const route = !!details?.route && places.length > 1;
  const labels: MapLabel[] = places.map((place, i) => {
    const [x, y] = projection([place.lon, place.lat]) ?? [width / 2, height / 2];
    // The order of a journey is on the map itself.
    const name = place.name.trim();
    return { name: (route && !/^\d/u.test(name) ? `${i + 1}. ${name}` : name).slice(0, 40), x: x / width, y: y / height };
  });
  const markers = labels.map(l => `<circle cx="${(l.x * width).toFixed(1)}" cy="${(l.y * height).toFixed(1)}" r="13" fill="#FF7A50" stroke="#FFFFFF" stroke-width="5"/>`).join("");
  const lands = areas.map((area, i) => {
    const color = AREA_COLORS[i % AREA_COLORS.length]!, d = [...area.shapes.map(shape => path(shape) ?? ""), area.outline.length ? softRing(area.outline.map(at)) : ""].join("");
    return `<path d="${d}" fill="${color}" fill-opacity="0.55" stroke="${color}" stroke-width="4" stroke-linejoin="round"/>`;
  }).join("");
  const areaLabels: MapLabel[] = areas.map(area => { const [x, y] = centre(area.ring.map(at)); return { name: area.name.slice(0, 40), x: Math.min(1, Math.max(0, x / width)), y: Math.min(1, Math.max(0, y / height)), area: true }; });
  // Today's borders would confuse a map of an old state.
  const old = areas.some(area => area.outline.length);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="100%" height="100%" fill="#BFDDE6"/>
<path d="${land}" fill="#F1E7CF" stroke="#7E9A9E" stroke-width="1.6" stroke-linejoin="round"/>
<clipPath id="land"><path d="${land}"/></clipPath>
<g clip-path="url(#land)">${lands}</g>
<path d="${borders}" fill="none" stroke="#B8A98A" stroke-width="1.2" stroke-dasharray="5 4"${old ? ' opacity="0.45"' : ""}/>
${route ? routeLines(places.map(p => at([p.lon, p.lat]))) : ""}
${markers}
</svg>`;
  const bytes = await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
  return { bytes, labels: [...labels, ...areaLabels] };
}
