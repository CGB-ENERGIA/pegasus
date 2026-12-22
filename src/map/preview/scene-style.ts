import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import { STREETS_URL } from "./open-tiles";
import { SATELLITE_TILES } from "./satellite";

/** Chão do preview: foto de satélite sobre o relevo, com as ruas desenhadas na largura real. */

/**
 * Largura em metros, no tamanho certo em qualquer aproximação (latitude do Maranhão). Só com valor fixo: misturada a uma
 * propriedade da rua, o MapLibre calcula pela aproximação do bloco, e a estrada afina de repente ao longe.
 */
const meters = (value: number): ExpressionSpecification => [
  "interpolate",
  ["exponential", 2],
  ["zoom"],
  12,
  (value * 2 ** 12) / 78_000,
  24,
  (value * 2 ** 24) / 78_000
];

const HIGHWAYS = ["motorway", "trunk", "primary"];
/** Da mais estreita à mais larga: nas esquinas a principal fica por cima. */
const ROADS: Array<{ id: string; classes: string[]; width: number }> = [
  { id: "track", classes: ["track"], width: 3.2 },
  { id: "service", classes: ["service"], width: 4.5 },
  { id: "street", classes: ["minor", "minor_construction"], width: 6.5 },
  { id: "avenue", classes: ["secondary", "tertiary"], width: 8 },
  { id: "highway", classes: HIGHWAYS, width: 9.5 }
];
const dirt: ExpressionSpecification = ["any", ["==", ["get", "surface"], "unpaved"], ["==", ["get", "class"], "track"]];

const road = (id: string, classes: string[], rest: Partial<LayerSpecification>) =>
  ({
    id,
    type: "line",
    source: "streets",
    "source-layer": "transportation",
    filter: ["in", ["get", "class"], ["literal", classes]],
    layout: { "line-cap": "round", "line-join": "round" },
    ...rest
  }) as LayerSpecification;

const empty = { type: "FeatureCollection" as const, features: [] };
/** Traço da rota: fino de longe e mais estreito que a rua de perto. */
const ROUTE_WIDTH: ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 12, 4, 17, 6, 20, 16, 23, 60];

export const sceneStyle = (photoZoom: number): StyleSpecification => ({
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    satellite: { type: "raster", tiles: [SATELLITE_TILES], tileSize: 256, maxzoom: photoZoom, attribution: "Imagem: Esri, Maxar, Earthstar Geographics" },
    relief: {
      type: "raster-dem",
      tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 14,
      encoding: "terrarium",
      attribution: "Relevo: Mapzen"
    },
    streets: { type: "vector", url: STREETS_URL, attribution: "Ruas: © OpenStreetMap, OpenMapTiles · Casas: Overture" },
    route: { type: "geojson", data: empty },
    "route-done": { type: "geojson", data: empty }
  },
  layers: [
    { id: "ground", type: "background", paint: { "background-color": "#4a4a3c" } },
    { id: "satellite", type: "raster", source: "satellite", paint: { "raster-fade-duration": 200, "raster-contrast": -0.12, "raster-saturation": -0.18, "raster-brightness-min": 0.06 } },
    ...ROADS.map(({ id, classes, width }) =>
      road(`edge-${id}`, classes, { paint: { "line-color": ["case", dirt, "#8a6a49", "#d9d2ca"], "line-width": meters(width + 1.6), "line-opacity": 0.8 } })
    ),
    ...ROADS.map(({ id, classes, width }) =>
      road(`road-${id}`, classes, {
        paint: { "line-color": ["case", dirt, "#b48a5f", id === "highway" ? "#4b484a" : "#6b6667"], "line-width": meters(width), "line-opacity": 0.94 }
      })
    ),
    road("road-center", HIGHWAYS, {
      minzoom: 15.5,
      layout: { "line-cap": "butt" },
      paint: { "line-color": "#f2c94c", "line-width": meters(0.45), "line-dasharray": [10, 10] }
    }),
    { id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#d8f4f8", "line-width": ROUTE_WIDTH, "line-opacity": 0.55 } },
    { id: "route-done", type: "line", source: "route-done", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#35c4dc", "line-width": ROUTE_WIDTH, "line-opacity": 0.95 } },
    {
      id: "road-name",
      type: "symbol",
      source: "streets",
      "source-layer": "transportation_name",
      minzoom: 15,
      layout: { "symbol-placement": "line", "text-field": ["coalesce", ["get", "name"], ["get", "ref"]], "text-font": ["Noto Sans Bold"], "text-size": 12, "symbol-spacing": 700 },
      paint: { "text-color": "#ffffff", "text-halo-color": "rgb(20 16 18 / 0.85)", "text-halo-width": 1.6 }
    }
  ],
  terrain: { source: "relief", exaggeration: 1.5 },
  sky: {
    "sky-color": "#5f9cc9",
    "horizon-color": "#efe3da",
    "fog-color": "#dfd6cf",
    "sky-horizon-blend": 0.75,
    "horizon-fog-blend": 0.6,
    "fog-ground-blend": 0.82
  }
});
