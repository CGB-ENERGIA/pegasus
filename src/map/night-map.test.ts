import { expect, test } from "bun:test";
import type { Map as MapLibre } from "maplibre-gl";
import { NIGHT_GLOW_LAYER, applyNightMap, nightPaint } from "./night-map";

const color = (id: string, type = "line") => Object.values(nightPaint({ id, type }))[0] as string;
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test("quanto maior a via, mais acesa", () => {
  const [path, minor, second, primary, trunk] = ["road_path", "road_minor_fill", "road_sec_fill_noramp", "road_pri_fill_noramp", "road_trunk_fill_noramp"].map((id) => luminance(color(id)));
  expect(path).toBeLessThan(minor);
  expect(minor).toBeLessThan(second);
  expect(second).toBeLessThan(primary);
  expect(primary).toBeLessThan(trunk);
});

test("de longe só o contorno é desenhado: ele é a rua; de perto some na noite", () => {
  const outline = nightPaint({ id: "road_trunk_case_noramp", type: "line" })["line-color"] as unknown[];
  expect(outline[4]).toBe(color("road_trunk_fill_noramp"));
  expect(outline.at(-1)).toBe(color("background", "background"));
});

test("nenhuma rua chega perto do brilho das rotas do Pegasus", () => {
  expect(luminance(color("road_mot_fill_noramp"))).toBeLessThan(luminance("#e0627f") * 0.6);
});

test("camada desconhecida fica como está", () => {
  expect(nightPaint({ id: "algo-novo", type: "line" })).toEqual({});
});

test("pinta só o mapa de fundo e põe o brilho das avenidas embaixo das ruas", () => {
  const painted: string[] = [];
  const layers = [
    { id: "background", type: "background" },
    { id: "road_trunk_case_noramp", type: "line", source: "carto", "source-layer": "roads" },
    { id: "road_trunk_fill_noramp", type: "line", source: "carto", "source-layer": "roads" },
    { id: "road_minor_fill", type: "line", source: "routes" }
  ];
  const map = {
    getStyle: () => ({ layers, sources: { carto: { type: "vector" }, routes: { type: "geojson" } } }),
    getLayer: (id: string) => layers.find((layer) => layer.id === id),
    addLayer: (layer: (typeof layers)[number], before: string) =>
      void layers.splice(layers.findIndex((item) => item.id === before), 0, layer),
    setPaintProperty: (id: string) => void painted.push(id)
  };
  applyNightMap(map as unknown as MapLibre);
  applyNightMap(map as unknown as MapLibre);
  expect(new Set(painted)).toEqual(new Set(["background", "road_trunk_case_noramp", "road_trunk_fill_noramp"]));
  expect(layers.map((layer) => layer.id).slice(0, 3)).toEqual(["background", NIGHT_GLOW_LAYER, "road_trunk_case_noramp"]);
});
