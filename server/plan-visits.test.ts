import { describe, expect, test } from "bun:test";
import type { DayPlan, PlannedWork } from "../src/types";
import { baseOfPrefix, fillTeams, visitRows } from "./plan-visits";

const at = (clock: string) => Date.parse(`2026-12-22T${clock}:00-03:00`);
const work = (id: number, latitude: number, change: Partial<PlannedWork> = {}): PlannedWork => ({
  id, order: id, time: "08:00", status: "CONCLUIDA", kind: null, category: "obra", pep: "MA-1", note: "440", city: "BACABAL", latitude, longitude: -45, points: [], ...change
});
const plan: DayPlan = {
  day: "2026-12-22", configured: true, updatedAt: 1, stale: false, error: null, unmatched: ["MA-STI-O013M"],
  teams: [
    { prefix: "MA-BCB-O001M", vehicleId: "11111", vehicleName: "AAA1A11", works: [work(1, -4), work(2, -6)] },
    { prefix: "MA-STI-O013M", vehicleId: null, vehicleName: null, works: [work(3, -4)] }
  ]
};
const vehicles = new Map([["11111", { plate: "AAA1A11", base: "PDS", supervisor: "FULANO" }]]);
const raw = {
  route: [{ latitude: -4.3, longitude: -45, timestamp: at("06:30"), speed: 40 }, { latitude: -4, longitude: -45, timestamp: at("08:00"), speed: 40 }, { latitude: -4.4, longitude: -45, timestamp: at("12:00"), speed: 40 }],
  stops: [
    { index: 0, kind: "start" as const, latitude: -4.3, longitude: -45, timestamp: at("06:30"), durationMinutes: 0, label: "", title: "" },
    { index: 1, kind: "stop" as const, latitude: -4, longitude: -45, timestamp: at("08:00"), durationMinutes: 90, label: "", title: "" },
    { index: 2, kind: "stop" as const, latitude: -4.22169, longitude: -44.77613, timestamp: at("10:30"), durationMinutes: 20, label: "", title: "" }
  ],
  distanceKm: 60
};

describe("linhas de Programado x Realizado", () => {
  const rows = visitRows(plan, vehicles, (id) => (id === "11111" ? raw : null), { open: false, now: at("23:59") });

  test("cada obra sai com a equipe, o carro e o resultado", () => {
    expect(rows.map((row) => [row.id, row.prefix, row.plate, row.base, row.supervisor, row.state])).toEqual([
      [1, "MA-BCB-O001M", "AAA1A11", "PDS", "FULANO", "visited"],
      [2, "MA-BCB-O001M", "AAA1A11", "PDS", "FULANO", "away"],
      [3, "MA-STI-O013M", null, "STI", null, "noVehicle"]
    ]);
    expect(rows[0]).toMatchObject({ day: "2026-12-22", arriveAt: at("08:00"), minutes: 90, status: "CONCLUIDA", note: "440", city: "BACABAL", vehicleId: "11111" });
  });

  test("quem não foi diz a que distância passou e onde mais ficou", () => {
    expect(rows[1].nearestM! / 1000).toBeGreaterThan(170);
    expect(rows[1].where).toMatchObject({ minutes: 90 });
    expect(rows[0].where).toBeNull();
  });
});

test("base pelo prefixo quando a equipe está sem veículo", () => {
  expect(baseOfPrefix("MA-STI-O013M")).toBe("STI");
  expect(baseOfPrefix("1 MA-ITM-V001M")).toBe("ITM");
  expect(baseOfPrefix("MA-BCBE003M")).toBe("BCB");
  expect(baseOfPrefix("CRX3N")).toBe("");
});

test("equipe cujo carro não tem percurso no dia fica com o carro dos outros dias", () => {
  const fleet = { ...plan, teams: plan.teams.map((team) => ({ ...team, vehicleId: `frota-${team.prefix}` })) };
  expect(fillTeams(plan, fleet).teams.map((team) => team.vehicleId)).toEqual(["11111", "frota-MA-STI-O013M"]);
});

test("a OS do dia explica a obra em que o carro não foi", () => {
  const order = { os: "1", kind: "corretiva" as const, reason: "Motor", from: at("09:40"), to: null, forecast: null, place: null, status: null };
  const rows = visitRows(plan, new Map([["11111", { plate: "AAA1A11", base: "PDS", supervisor: "FULANO" }]]), (id) => (id === "11111" ? raw : null), { open: false, now: at("23:59"), workshopOf: (plate, day) => (plate === "AAA1A11" && day === "2026-12-22" ? [order] : []) });
  expect(rows.map((row) => [row.state, row.workshop?.reason ?? null])).toEqual([["visited", null], ["workshop", "Motor"], ["noVehicle", null]]);
});
