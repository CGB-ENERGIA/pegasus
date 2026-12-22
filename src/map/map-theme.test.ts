import { expect, test } from "bun:test";
import type { Map as MapLibre } from "maplibre-gl";
import { applyMapTheme, paintThemeFor } from "./map-theme";

function fakeMap() {
  const layers: Array<{ id: string; type: string; source: string; paint: Record<string, unknown> }> = [
    { id: "base-labels", type: "symbol", source: "bases", paint: { "text-color": "#f4efef", "text-halo-color": "#121010", "text-halo-width": 1.6 } },
    { id: "fuel-labels", type: "symbol", source: "fuel", paint: { "text-color": "#e8f3ea", "text-halo-color": "#121010" } },
    // Número dentro de bolinha escura: sem halo, tem que continuar branco nos dois temas.
    { id: "stop-numbers", type: "symbol", source: "stops", paint: { "text-color": "#ffffff" } },
    { id: "vehicle-halo", type: "circle", source: "vehicles", paint: { "circle-color": "#121010" } },
    { id: "carto-labels", type: "symbol", source: "carto", paint: { "text-color": "#999999", "text-halo-color": "#121010" } }
  ];
  const sources: Record<string, { type: string }> = { bases: { type: "geojson" }, fuel: { type: "geojson" }, stops: { type: "geojson" }, vehicles: { type: "geojson" }, carto: { type: "vector" } };
  const map = {
    getStyle: () => ({ layers, sources }),
    getLayer: (id: string) => layers.find((l) => l.id === id),
    setPaintProperty: (id: string, key: string, value: unknown) => {
      layers.find((l) => l.id === id)!.paint[key] = value;
    }
  };
  return { map: map as unknown as MapLibre, paint: (id: string) => layers.find((l) => l.id === id)!.paint };
}

test("no claro, rótulo vira texto escuro com halo branco; voltando ao escuro, os originais voltam", () => {
  const { map, paint } = fakeMap();
  applyMapTheme(map, "light");
  expect(paint("base-labels")["text-color"]).toBe("#1d1819");
  expect(paint("base-labels")["text-halo-color"]).toBe("#ffffff");
  expect(paint("fuel-labels")["text-color"]).toBe("#1f5a35");
  applyMapTheme(map, "dark");
  expect(paint("base-labels")["text-color"]).toBe("#f4efef");
  expect(paint("base-labels")["text-halo-color"]).toBe("#121010");
  expect(paint("fuel-labels")["text-color"]).toBe("#e8f3ea");
});

test("não mexe no que não é rótulo do Pegasus: número em bolinha escura e rótulos do mapa de fundo", () => {
  const { map, paint } = fakeMap();
  applyMapTheme(map, "light");
  expect(paint("stop-numbers")["text-color"]).toBe("#ffffff");
  expect(paint("carto-labels")["text-color"]).toBe("#999999");
});

test("o halo dos veículos fica branco no claro e escuro no escuro", () => {
  const { map, paint } = fakeMap();
  applyMapTheme(map, "light");
  expect(paint("vehicle-halo")["circle-color"]).toBe("#ffffff");
  applyMapTheme(map, "dark");
  expect(paint("vehicle-halo")["circle-color"]).toBe("#121010");
});

test("as cores do mapa seguem o fundo que está no mapa, não o tema da página: o satélite é escuro mesmo no tema claro", () => {
  expect(paintThemeFor("light")).toBe("light");
  expect(paintThemeFor("dark")).toBe("dark");
  expect(paintThemeFor("satellite")).toBe("dark");
});
