import { expect, test } from "bun:test";
import type { StopInsightRow, StopInsights, VehicleTotals } from "./insights";
import { buildTeamNodes, inScope, readTeamScope, scopeInsights, scopePath, scopeVehicles, toggleTeam } from "./team-scope";

const vehicle = (plate: string, processo: string, base: string, extra: { sector?: string; vehicleType?: string } = {}) => ({ plate, team: { processo, base }, ...extra });
const fleet = [
  vehicle("GER1A11", "GERE", "BCB"),
  vehicle("GER2B22", "GERE", "STI"),
  vehicle("POD3C33", "PODA", "BCB"),
  vehicle("MOT4D44", "GERE", "BCB", { vehicleType: "MOTO" }),
  vehicle("RES5E55", "GSTC", "ITM", { sector: "RESERVA" })
];

test("motos ficam num grupo próprio: GERE tem os mesmos carros do painel de equipes", () => {
  expect(scopePath(fleet[3])).toEqual(["MOTOS", "MOTOS/BCB"]);
  expect(scopePath(fleet[0])).toEqual(["GERE", "GERE/BCB"]);
  expect(buildTeamNodes(fleet).map((node) => [node.key, node.count])).toEqual([["GOMAN", 1], ["GERE", 2], ["RESERVA", 1], ["MOTOS", 1]]);
});

test("a árvore vai do grupo à base, com GOMAN aberto por processo, e a soma dos grupos é a frota", () => {
  const nodes = buildTeamNodes(fleet);
  expect(nodes[0].children.map((node) => [node.key, node.label])).toEqual([["GOMAN/PODA", "PODA"]]);
  expect(nodes[0].children[0].children.map((node) => [node.key, node.label, node.count])).toEqual([["GOMAN/PODA/BCB", "Bacabal", 1]]);
  expect(nodes[1].children.map((node) => node.label)).toEqual(["Bacabal", "Santa Inês"]);
  expect(nodes.reduce((sum, node) => sum + node.count, 0)).toBe(fleet.length);
});

test("grupo e base se somam como condições", () => {
  const plates = (groups: string[], base: string | null) => fleet.filter((item) => inScope(item, { groups, base })).map((item) => item.plate);
  expect(plates([], null)).toHaveLength(5);
  expect(plates(["GERE"], null)).toEqual(["GER1A11", "GER2B22"]);
  expect(plates(["GERE", "GOMAN/PODA"], "BCB")).toEqual(["GER1A11", "POD3C33"]);
  expect(plates([], "BCB")).toEqual(["GER1A11", "POD3C33", "MOT4D44"]);
});

test("marcar todas as bases de um grupo vira o grupo; desmarcar uma mantém as outras", () => {
  const both = toggleTeam(toggleTeam([], "GERE/BCB", fleet), "GERE/STI", fleet);
  expect(both).toEqual(["GERE"]);
  expect(toggleTeam(both, "GERE/BCB", fleet)).toEqual(["GERE/STI"]);
});

const row = (plate: string, totalMinutes: number, stopCount = 1): StopInsightRow => ({ vehicleId: plate, plate, name: plate, placeName: "", durationMinutes: 0, totalMinutes, stopCount, timestamp: 0, events: [] });
const totals = (plate: string, n: number): VehicleTotals => ({ plate, movingMinutes: 100 * n, fuelMinutes: 10 * n, hotelMinutes: 0, fieldMinutes: 50 * n, distanceKm: 80 * n, cardKm: 60 * n, liters: 10 * n, spend: 60 * n, refills: n });
const insights = {
  deslocamento: [row("GER1A11", 100), row("GER2B22", 200)], primeiroServico: [], postos: [row("GER1A11", 10), row("GER2B22", 20)], hoteis: [], paradas: [], menosProdutivas: [row("GER1A11", 50), row("GER2B22", 100)], foraDoCampo: [],
  audit: { semParada: [row("GER1A11", 0, 3), row("GER2B22", 0, 2)], postoSemCartao: [row("GER2B22", 5, 4)], consumo: [], hodometro: [], jornada: [], unmatchedCount: 5, stationOnlyCount: 4, fleetKmPerLiter: 6, gpsUntil: 0 },
  perVehicle: [totals("GER1A11", 1), totals("GER2B22", 2)],
  totals: { movingMinutes: 300, fuelMinutes: 30, hotelMinutes: 0, fieldMinutes: 150, totalMinutes: 480, distanceKm: 240, cardKm: 180, liters: 30, spend: 180, refillCount: 3, fuelTeams: 2, hotelTeams: 0 },
  meta: { teamCount: 2, dayCount: 1, from: "", to: "" }
} as unknown as StopInsights;

test("com filtro, listas, totais, contagens e consumo são só das equipes escolhidas", () => {
  const scoped = scopeInsights(insights, (plate) => plate === "GER1A11");
  expect(scoped.deslocamento.map((item) => item.plate)).toEqual(["GER1A11"]);
  expect(scoped.totals).toEqual({ movingMinutes: 100, fuelMinutes: 10, hotelMinutes: 0, fieldMinutes: 50, totalMinutes: 160, distanceKm: 80, cardKm: 60, liters: 10, spend: 60, refillCount: 1, fuelTeams: 1, hotelTeams: 0 });
  expect(scoped.audit).toMatchObject({ unmatchedCount: 3, stationOnlyCount: 0, fleetKmPerLiter: 6 });
  expect(scoped.meta.teamCount).toBe(1);
});

test("escolher todo mundo dá os mesmos números de não filtrar", () => {
  const all = scopeInsights(insights, () => true);
  expect(all.totals).toEqual(insights.totals);
  expect(all.audit).toMatchObject({ unmatchedCount: 5, stationOnlyCount: 4, fleetKmPerLiter: 6 });
});

test("carro que rodou no período e saiu do cadastro entra em Outros, e não some da conta", () => {
  const all = scopeVehicles(fleet, ["GER1A11", "SUM9Z99"]);
  expect(all).toHaveLength(6);
  expect(buildTeamNodes(all).find((node) => node.key === "OUTROS")?.count).toBe(1);
});

test("filtro guardado: valor estragado cai em todas as equipes", () => {
  const store = (value: string | null) => ({ getItem: () => value });
  expect(readTeamScope(store(null))).toEqual({ groups: [], base: null });
  expect(readTeamScope(store("{x"))).toEqual({ groups: [], base: null });
  expect(readTeamScope(store('{"groups":["GERE",3],"base":"BCB"}'))).toEqual({ groups: ["GERE"], base: "BCB" });
});
