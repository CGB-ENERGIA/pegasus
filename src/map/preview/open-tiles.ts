import { VectorTile, type VectorTileFeature } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { PMTiles } from "pmtiles";

/** Ruas (OpenStreetMap) e contornos de casas (Overture: Google, Microsoft e OpenStreetMap), de fontes abertas e sem chave. */

export const STREETS_URL = "https://tiles.openfreemap.org/planet";
const HOUSE_CATALOG = "https://stac.overturemaps.org/catalog.json";
const houseArchive = (release: string) => `https://overturemaps-extras-us-west-2.s3.amazonaws.com/tiles/${release}/buildings.pmtiles`;

export const TILE_ZOOM = 14;
const TILES = 2 ** TILE_ZOOM;

export interface Tile {
  x: number;
  y: number;
}
export const tileKey = ({ x, y }: Tile) => `${x}/${y}`;

/** Posição em blocos, com fração. */
export function tilePlace(longitude: number, latitude: number): Tile {
  const lat = (latitude * Math.PI) / 180;
  return { x: ((longitude + 180) / 360) * TILES, y: ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * TILES };
}
const lngLat = (x: number, y: number): [number, number] => [
  (x / TILES) * 360 - 180,
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / TILES))) * 180) / Math.PI
];

/** A rua pode sair por um instante do bloco em que estão os sinais: carrega também os encostados na rota. */
const BESIDE = 0.4;

export function tilesAlong(points: ReadonlyArray<{ longitude: number; latitude: number }>): Tile[] {
  const tiles = new Map<string, Tile>();
  const add = (x: number, y: number) => {
    for (const dx of [-BESIDE, BESIDE])
      for (const dy of [-BESIDE, BESIDE]) {
        const tile = { x: Math.floor(x + dx), y: Math.floor(y + dy) };
        tiles.set(tileKey(tile), tile);
      }
  };
  points.forEach((point, index) => {
    const from = tilePlace(point.longitude, point.latitude);
    const next = points[index + 1];
    const to = next ? tilePlace(next.longitude, next.latitude) : from;
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 0.3));
    for (let step = 0; step < steps; step += 1) add(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
  });
  return [...tiles.values()];
}

export interface Building {
  ring: Array<[number, number]>;
  height?: number;
}

const streets = new Map<string, Promise<Array<Array<[number, number]>>>>();
const houses = new Map<string, Promise<Building[]>>();
let streetsTemplate: Promise<string> | null = null;
let archive: Promise<PMTiles> | null = null;

/** Guarda a promessa; se falhar, esquece, para a próxima tentativa buscar de novo. */
function once<T>(store: Map<string, Promise<T>>, key: string, load: () => Promise<T>) {
  let value = store.get(key);
  if (!value) {
    value = load();
    value.catch(() => store.delete(key));
    store.set(key, value);
  }
  return value;
}

const json = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Mapa aberto respondeu ${response.status}.`);
  return response.json();
};

/** Corta a linha na borda do bloco: os vizinhos repetem um pedaço, e cortadas elas se encontram num ponto só. */
function clipLine(line: Array<{ x: number; y: number }>, extent: number) {
  const pieces: Array<Array<{ x: number; y: number }>> = [];
  let piece: Array<{ x: number; y: number }> = [];
  for (let index = 1; index < line.length; index += 1) {
    const [a, b] = [line[index - 1], line[index]];
    let [from, to] = [0, 1];
    for (const [start, size] of [[a.x, b.x - a.x], [a.y, b.y - a.y]]) {
      for (const [limit, side] of [[0, 1], [extent, -1]]) {
        const distance = (start - limit) * side;
        const speed = size * side;
        if (speed === 0) {
          if (distance < 0) [from, to] = [1, 0];
        } else if (speed > 0) from = Math.max(from, -distance / speed);
        else to = Math.min(to, -distance / speed);
      }
    }
    if (from >= to) {
      if (piece.length > 1) pieces.push(piece);
      piece = [];
      continue;
    }
    const cut = (part: number) => ({ x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part });
    if (!piece.length || from > 0) {
      if (piece.length > 1) pieces.push(piece);
      piece = [cut(from)];
    }
    piece.push(cut(to));
    if (to < 1) {
      pieces.push(piece);
      piece = [];
    }
  }
  if (piece.length > 1) pieces.push(piece);
  return pieces;
}

const DRIVABLE = new Set(["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "track"]);

/** Ruas por onde passa carro, bloco a bloco. */
export function loadStreets(tile: Tile) {
  return once(streets, tileKey(tile), async () => {
    streetsTemplate ??= json(STREETS_URL).then((info: { tiles: string[] }) => info.tiles[0]);
    streetsTemplate.catch(() => (streetsTemplate = null));
    const url = (await streetsTemplate).replace("{z}", String(TILE_ZOOM)).replace("{x}", String(tile.x)).replace("{y}", String(tile.y));
    const response = await fetch(url);
    if (!response.ok) return [];
    const layer = new VectorTile(new Pbf(new Uint8Array(await response.arrayBuffer()))).layers.transportation;
    const lines: Array<Array<[number, number]>> = [];
    for (let index = 0; index < (layer?.length ?? 0); index += 1) {
      const feature: VectorTileFeature = layer.feature(index);
      if (!DRIVABLE.has(String(feature.properties.class).replace("_construction", ""))) continue;
      for (const part of feature.loadGeometry())
        for (const piece of clipLine(part, feature.extent))
          lines.push(piece.map(({ x, y }) => lngLat(tile.x + x / feature.extent, tile.y + y / feature.extent)));
    }
    return lines;
  });
}

/** Contornos das casas do bloco. Cada casa aparece num bloco só: o do seu centro. */
export function loadHouses(tile: Tile) {
  return once(houses, tileKey(tile), async () => {
    // As edições antigas saem do ar: pergunta qual é a atual.
    archive ??= json(HOUSE_CATALOG).then((catalog: { latest: string }) => new PMTiles(houseArchive(catalog.latest)));
    archive.catch(() => (archive = null));
    const data = await (await archive).getZxy(TILE_ZOOM, tile.x, tile.y);
    const layer = data && new VectorTile(new Pbf(new Uint8Array(data.data))).layers.building;
    const found: Building[] = [];
    for (let index = 0; index < (layer?.length ?? 0); index += 1) {
      const feature = layer!.feature(index);
      if (feature.properties.is_underground === true) continue;
      const outline = feature.loadGeometry()[0];
      if (!outline || outline.length < 4) continue;
      const ring = outline.slice(0, -1);
      const [x, y] = [ring.reduce((sum, point) => sum + point.x, 0) / ring.length, ring.reduce((sum, point) => sum + point.y, 0) / ring.length];
      if (x < 0 || y < 0 || x >= feature.extent || y >= feature.extent) continue;
      const height = Number(feature.properties.height);
      found.push({
        ring: ring.map((point) => lngLat(tile.x + point.x / feature.extent, tile.y + point.y / feature.extent)),
        ...(height > 0 ? { height } : {})
      });
    }
    return found;
  });
}
