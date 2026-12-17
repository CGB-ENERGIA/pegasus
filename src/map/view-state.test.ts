import { expect, test } from "bun:test";
import { DEFAULT_VIEW, parseViewState, VIEW_KEY, writeViewState, readViewState, type ViewState } from "./view-state";

test("sem nada salvo, usa os padrões", () => {
  expect(parseViewState(null)).toEqual(DEFAULT_VIEW);
});

test("JSON quebrado volta aos padrões", () => {
  expect(parseViewState("{não é json")).toEqual(DEFAULT_VIEW);
  expect(parseViewState("[1,2,3]")).toEqual(DEFAULT_VIEW);
});

test("valores válidos são mantidos", () => {
  const saved: ViewState = {
    selectedId: "64621",
    selectedDay: "2026-12-14",
    counterFocus: "nao",
    sideMenuOpen: false,
    lunchLayer: true,
    showFuelStations: false,
    showHotels: true,
    showBases: false,
    planLayer: true,
    basemap: "satellite",
    statusFilters: ["moving", "offline"],
    includeMotos: false,
    includeGroups: [],
    groupSelection: ["GOMAN/PODA"]
  };
  expect(parseViewState(JSON.stringify(saved))).toEqual(saved);
});

test("valor inválido cai para o padrão só daquele campo", () => {
  const state = parseViewState(
    JSON.stringify({ basemap: "marte", statusFilters: ["voando", "moving"], showHotels: "sim", lunchLayer: true, selectedId: 123 })
  );
  expect(state.basemap).toBe(DEFAULT_VIEW.basemap);
  expect(state.statusFilters).toEqual(["moving"]);
  expect(state.showHotels).toBe(DEFAULT_VIEW.showHotels);
  expect(state.selectedId).toBe(DEFAULT_VIEW.selectedId);
  expect(state.lunchLayer).toBe(true);
});

test("dia com formato errado é descartado", () => {
  expect(parseViewState(JSON.stringify({ selectedDay: "14/12" })).selectedDay).toBeNull();
});

test("grava e lê pelo mesmo armazenamento", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  writeViewState(storage, { ...DEFAULT_VIEW, planLayer: false, selectedId: "abc" });
  expect(data.has(VIEW_KEY)).toBe(true);
  expect(readViewState(storage)).toMatchObject({ planLayer: false, selectedId: "abc" });
});

test("sem armazenamento disponível, não quebra", () => {
  expect(readViewState(undefined)).toEqual(DEFAULT_VIEW);
  expect(() => writeViewState(undefined, DEFAULT_VIEW)).not.toThrow();
});

test("sem status salvo, todos ficam marcados", () => {
  expect(parseViewState("{}").statusFilters).toEqual(["moving", "stopped", "service", "offline"]);
});

test("motos vêm desmarcadas e a escolha é lembrada", () => {
  expect(DEFAULT_VIEW.includeMotos).toBe(false);
  expect(parseViewState(JSON.stringify({ includeMotos: true })).includeMotos).toBe(true);
  expect(parseViewState(JSON.stringify({ includeMotos: "sim" })).includeMotos).toBe(false);
});

test("grupos opcionais (frota, transporte, outros) vêm desmarcados e a escolha é lembrada", () => {
  expect(DEFAULT_VIEW.includeGroups).toEqual([]);
  expect(parseViewState(JSON.stringify({ includeGroups: ["FROTA", "GERE", "OUTROS"] })).includeGroups).toEqual(["FROTA", "OUTROS"]);
  expect(parseViewState(JSON.stringify({ includeGroups: "FROTA" })).includeGroups).toEqual([]);
});

test("grupos marcados na árvore voltam ao recarregar; valor inválido vira lista vazia", () => {
  expect(parseViewState(JSON.stringify({ groupSelection: ["GOMAN/PODA", "GERE", "GERE", 3, ""] })).groupSelection).toEqual(["GOMAN/PODA", "GERE"]);
  expect(parseViewState(JSON.stringify({ groupSelection: "GERE" })).groupSelection).toEqual([]);
});
