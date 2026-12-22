import { expect, test } from "bun:test";
import type { Map as MapLibre } from "maplibre-gl";
import { AVENUE_GLOW_LAYER, paintStreets, streetPaint } from "./street-map";

const color = (id: string, type = "line") => Object.values(streetPaint({ id, type }, "dark"))[0] as string;
/** De dia a cor muda com o zoom; vale a primeira, a da visão geral. */
const day = (id: string, type = "line") => {
  const value = Object.values(streetPaint({ id, type }, "light"))[0] as string | unknown[];
  return (Array.isArray(value) ? value[4] : value) as string;
};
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
  const outline = streetPaint({ id: "road_trunk_case_noramp", type: "line" }, "dark")["line-color"] as unknown[];
  expect(outline[4]).toBe(color("road_trunk_fill_noramp"));
  expect(outline.at(-1)).toBe(color("background", "background"));
});

test("nenhuma rua chega perto do brilho das rotas do Pegasus", () => {
  expect(luminance(color("road_mot_fill_noramp"))).toBeLessThan(luminance("#e0627f") * 0.6);
});

test("de dia inverte: quanto maior a via, mais escura sobre o chão claro, e o nome da cidade se lê", () => {
  const ground = luminance(day("background", "background"));
  const roads = ["road_path", "road_minor_fill", "road_sec_fill_noramp", "road_pri_fill_noramp", "road_trunk_fill_noramp"].map((id) => luminance(day(id)));
  expect([...roads].sort((a, b) => b - a)).toEqual(roads);
  expect(roads[0]).toBeLessThan(ground - 15);
  expect(luminance(day("place_town", "symbol"))).toBeLessThan(80);
});

test("de dia, bem de perto as ruas comuns ficam brancas, sem competir com os veículos", () => {
  const street = streetPaint({ id: "road_minor_fill", type: "line" }, "light")["line-color"] as unknown[];
  expect(street.at(-1)).toBe("#ffffff");
});

test("camada desconhecida fica como está", () => {
  expect(streetPaint({ id: "algo-novo", type: "line" }, "dark")).toEqual({});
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
  paintStreets(map as unknown as MapLibre, "dark");
  paintStreets(map as unknown as MapLibre, "light");
  expect(new Set(painted)).toEqual(new Set(["background", "road_trunk_case_noramp", "road_trunk_fill_noramp", AVENUE_GLOW_LAYER]));
  expect(layers.map((layer) => layer.id).slice(0, 3)).toEqual(["background", AVENUE_GLOW_LAYER, "road_trunk_case_noramp"]);
});
