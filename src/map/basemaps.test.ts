import { expect, test } from "bun:test";
import type { Map as MapLibre } from "maplibre-gl";
import { applyBasemap, mapSurface } from "./basemaps";

function fakeMap() {
  const sources: Record<string, { type: string }> = {
    carto: { type: "vector" },
    stops: { type: "geojson" },
    bases: { type: "geojson" },
    "plan-areas": { type: "geojson" }
  };
  const layers: Array<{ id: string; type: string; source?: string; visibility: string }> = [
    { id: "background", type: "background", visibility: "visible" },
    { id: "roads", type: "line", source: "carto", visibility: "visible" },
    { id: "base-pins", type: "symbol", source: "bases", visibility: "visible" },
    { id: "plan-areas", type: "fill", source: "plan-areas", visibility: "visible" },
    { id: "stop-points", type: "circle", source: "stops", visibility: "visible" },
    { id: "stop-base-pins", type: "symbol", source: "stops", visibility: "visible" }
  ];
  const map = {
    getSource: (id: string) => sources[id],
    addSource: (id: string, source: { type: string }) => void (sources[id] = source),
    getLayer: (id: string) => layers.find((layer) => layer.id === id),
    addLayer: (layer: { id: string; type: string; source: string }, before?: string) => {
      const at = before ? layers.findIndex((item) => item.id === before) : layers.length;
      layers.splice(at, 0, { ...layer, visibility: "none" });
    },
    getStyle: () => ({ layers, sources }),
    setLayoutProperty: (id: string, _key: string, value: string) => {
      layers.find((layer) => layer.id === id)!.visibility = value;
    }
  };
  return { map: map as unknown as MapLibre, layers };
}
const visible = (layers: Array<{ id: string; visibility: string }>) => layers.filter((l) => l.visibility === "visible").map((l) => l.id);

test("no satélite, tudo que o Pegasus desenha continua visível; só o mapa de fundo sai", () => {
  const { map, layers } = fakeMap();
  applyBasemap(map, "satellite");
  expect(visible(layers)).toEqual(["pegasus-satellite", "pegasus-satellite-labels", "base-pins", "plan-areas", "stop-points", "stop-base-pins"]);
});

test("o satélite entra por baixo de todas as camadas do Pegasus", () => {
  const { map, layers } = fakeMap();
  applyBasemap(map, "satellite");
  const ids = layers.map((layer) => layer.id);
  expect(ids.indexOf("pegasus-satellite-labels")).toBeLessThan(ids.indexOf("base-pins"));
});

test("voltando ao mapa escuro, o fundo volta e o satélite sai", () => {
  const { map, layers } = fakeMap();
  applyBasemap(map, "satellite");
  applyBasemap(map, "dark");
  expect(visible(layers)).toEqual(["background", "roads", "base-pins", "plan-areas", "stop-points", "stop-base-pins"]);
});

test("o satélite vale em qualquer tema; sem satélite, o fundo acompanha o tema", () => {
  expect(mapSurface("satellite", "dark")).toBe("satellite");
  expect(mapSurface("satellite", "light")).toBe("satellite");
  expect(mapSurface("dark", "dark")).toBe("dark");
  expect(mapSurface("dark", "light")).toBe("light");
});

test("no tema claro, só o fundo claro aparece (o vetorial escuro e o satélite saem) e o que o Pegasus desenha continua", () => {
  const { map, layers } = fakeMap();
  applyBasemap(map, "light");
  expect(visible(layers)).toEqual(["pegasus-light", "pegasus-light-labels", "base-pins", "plan-areas", "stop-points", "stop-base-pins"]);
  applyBasemap(map, "satellite");
  expect(visible(layers)).toEqual(["pegasus-satellite", "pegasus-satellite-labels", "base-pins", "plan-areas", "stop-points", "stop-base-pins"]);
  applyBasemap(map, "dark");
  expect(visible(layers)).toEqual(["background", "roads", "base-pins", "plan-areas", "stop-points", "stop-base-pins"]);
});
