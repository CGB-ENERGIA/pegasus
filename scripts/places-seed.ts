/**
 * Gera `data/pois/places-seed.json`: cidades do Maranhão e da beira dos estados vizinhos, do OpenStreetMap
 * (via OpenFreeMap). Rodar só se faltar cidade: `bun scripts/places-seed.ts`.
 */
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";

const ZOOM = 10;
const AREA = { west: -49, east: -41.5, south: -10.4, north: -0.9 };
const TILES = 2 ** ZOOM;
const tileX = (longitude: number) => Math.floor(((longitude + 180) / 360) * TILES);
const tileY = (latitude: number) => {
  const lat = (latitude * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * TILES);
};

const info = (await (await fetch("https://tiles.openfreemap.org/planet")).json()) as { tiles: string[] };
const jobs: Array<Promise<Array<{ name: string; latitude: number; longitude: number; class: string }>>> = [];
for (let x = tileX(AREA.west); x <= tileX(AREA.east); x += 1)
  for (let y = tileY(AREA.north); y <= tileY(AREA.south); y += 1)
    jobs.push(
      (async () => {
        const url = info.tiles[0].replace("{z}", String(ZOOM)).replace("{x}", String(x)).replace("{y}", String(y));
        const response = await fetch(url);
        if (!response.ok) return [];
        const layer = new VectorTile(new Pbf(new Uint8Array(await response.arrayBuffer()))).layers.place;
        return Array.from({ length: layer?.length ?? 0 }, (_, index) => layer.feature(index)).flatMap((feature) => {
          const kind = String(feature.properties.class);
          const point = feature.loadGeometry()[0][0];
          const inside = point.x >= 0 && point.y >= 0 && point.x < feature.extent && point.y < feature.extent;
          if (!["city", "town"].includes(kind) || !inside || !feature.properties.name) return [];
          const [px, py] = [x + point.x / feature.extent, y + point.y / feature.extent];
          return [{
            name: String(feature.properties.name),
            longitude: Number(((px / TILES) * 360 - 180).toFixed(4)),
            latitude: Number(((Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / TILES))) * 180) / Math.PI).toFixed(4)),
            class: kind
          }];
        });
      })()
    );
const places = (await Promise.all(jobs)).flat().sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
await Bun.write("data/pois/places-seed.json", `[\n${places.map(({ name, latitude, longitude }) => JSON.stringify([name, latitude, longitude])).join(",\n")}\n]\n`);
console.log(places.length, "cidades");
