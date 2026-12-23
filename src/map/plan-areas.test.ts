import { expect, test } from "bun:test";
import type { PlannedWork, TeamPlan } from "../types";
import { distanceMeters } from "./fuel";
import { planFeatures, planSwirls } from "./plan-areas";
import { parseViewState } from "./view-state";

const work = (id: number, latitude: number | null, longitude: number | null, points: PlannedWork["points"] = []) =>
  ({ id, order: id, time: null, status: "PROGRAMADA", kind: null, category: null, pep: null, note: null, city: "Pio XII", latitude, longitude, points }) as PlannedWork;
const team = (vehicleId: string | null, works: PlannedWork[]): TeamPlan => ({ prefix: `T-${vehicleId}`, vehicleId, vehicleName: null, works });
const teams = [team("a", [work(1, -4, -45), work(2, -4.5, -45.2)]), team("b", [work(1, -3, -44)]), team(null, [work(1, -2, -43)])];

test("sem veículo escolhido: um raio por obra dos veículos que estão no mapa, sem pinos", () => {
  const out = planFeatures(teams, new Set(["a", "b"]), null);
  expect(out.areas.map((area) => area.properties.team)).toEqual(["T-a", "T-a", "T-b"]);
  expect(out.points).toEqual([]);
});

test("equipe de veículo fora do filtro não aparece", () => {
  expect(planFeatures(teams, new Set(["b"]), null).areas.map((area) => area.properties.team)).toEqual(["T-b"]);
});

test("com veículo escolhido: só a região dele, com o número de cada obra", () => {
  const out = planFeatures(teams, new Set(["a", "b"]), "a");
  expect(out.areas.map((area) => area.properties.team)).toEqual(["T-a", "T-a"]);
  expect(out.areas.every((area) => area.properties.selected === 1)).toBe(true);
  expect(out.points.map((point) => point.properties.order)).toEqual([1, 2]);
});

test("veículo escolhido sem programação não mostra a dos outros", () => {
  expect(planFeatures(teams, new Set(["a", "b", "c"]), "c")).toEqual({ areas: [], points: [] });
});

test("obra sem localização fica de fora", () => {
  expect(planFeatures([team("a", [work(1, null, null)])], new Set(["a"]), null).areas).toEqual([]);
});

test("o raio padrão é de 3 km em torno da obra", () => {
  const ring = planFeatures([team("a", [work(1, -4, -45)])], new Set(["a"]), null).areas[0].geometry.coordinates[0];
  expect(ring[0]).toEqual(ring[ring.length - 1]);
  for (const [longitude, latitude] of ring) {
    const meters = distanceMeters(-4, -45, latitude, longitude);
    expect(Math.abs(meters - 3000)).toBeLessThan(60);
  }
});

test("o raio cresce para cobrir os pontos da obra", () => {
  const far = work(1, -4, -45, [{ code: "p", latitude: -4.06, longitude: -45 }]);
  const ring = planFeatures([team("a", [far])], new Set(["a"]), null).areas[0].geometry.coordinates[0];
  const meters = distanceMeters(-4, -45, ring[0][1], ring[0][0]);
  expect(meters).toBeGreaterThan(6600);
});

test("programação vem ligada, mesmo para quem tinha o valor antigo salvo desligado", () => {
  expect(parseViewState(JSON.stringify({ showPlan: false })).planLayer).toBe(true);
  expect(parseViewState(JSON.stringify({ planLayer: false })).planLayer).toBe(false);
});

test("um redemoinho por lugar: equipes na mesma obra não empilham vários", () => {
  const same = [team("a", [work(1, -4, -45)]), team("b", [work(1, -4, -45, [{ code: "x", latitude: -4.05, longitude: -45 }]), work(2, -4.5, -45.2)])];
  const { areas } = planFeatures(same, new Set(["a", "b"]), null);
  const swirls = planSwirls(areas);
  expect(swirls.map((item) => item.geometry.coordinates)).toEqual([[-45, -4], [-45.2, -4.5]]);
  // Fica com o maior raio dos que estão no lugar.
  expect(swirls[0].properties.scale).toBeGreaterThan(swirls[1].properties.scale);
  expect(planSwirls([])).toEqual([]);
});

test("local estimado vai marcado para o mapa", () => {
  const eme = { ...work(1, -4, -45), estimated: { minutes: 90, cityKm: 2 } };
  const { areas } = planFeatures([team("a", [eme, work(2, -4.1, -45)])], new Set(["a"]), "a");
  expect(areas.map((area) => area.properties.estimated)).toEqual([1, 0]);
});
