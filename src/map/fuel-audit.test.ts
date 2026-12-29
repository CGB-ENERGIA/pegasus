import { expect, test } from "bun:test";
import type { FuelRefill, StopPoint, Vehicle } from "../types";
import { buildFuelAudit } from "./fuel-audit";

const at = (day: string, clock: string) => Date.parse(`${day}T${clock}:00-03:00`);
const car = (day: string, plate: string, km: number) => ({
  id: plate, plate, name: plate, status: "stopped", distanceTodayKm: km, movingMinutes: 60,
  route: [{ latitude: -4, longitude: -44, timestamp: at(day, "08:00"), speed: 40 }, { latitude: -4.3, longitude: -44, timestamp: at(day, "17:00"), speed: 40 }],
  stops: [{ index: 1, kind: "stop", latitude: -4.1, longitude: -44, timestamp: at(day, "12:00"), durationMinutes: 20, label: "", title: "" } as StopPoint]
}) as unknown as Vehicle;
const refill = (day: string, plate: string, liters: number) => ({ id: `${day}${plate}`, plate, timestamp: at(day, "12:05"), day, liters, totalValue: liters * 6, stationName: "Posto Joyce", odometer: null }) as unknown as FuelRefill;
const stations = [{ id: "1", name: "Posto Joyce", brand: null, latitude: -4.1, longitude: -44 }];

const covered = { day: "2026-12-14", vehicles: [car("2026-12-14", "AAA1A11", 100), car("2026-12-14", "BBB2B22", 50)], refills: [refill("2026-12-14", "AAA1A11", 10)], stations };
const silent = { day: "2026-12-15", vehicles: [car("2026-12-15", "AAA1A11", 300), car("2026-12-15", "BBB2B22", 80)], refills: [], stations };

test("sem nenhum abastecimento da frota no dia, parada em posto não acusa ninguém", () => {
  const audit = buildFuelAudit([silent]);
  expect(audit.stationOnlyCount).toBe(0);
  expect(audit.postoSemCartao).toEqual([]);
  expect(audit.cardDays).toBe(0);
});

test("no dia com abastecimento, quem parou no posto sem o cartão continua aparecendo", () => {
  const audit = buildFuelAudit([covered, silent]);
  expect(audit.postoSemCartao.map((row) => [row.plate, row.stopCount])).toEqual([["BBB2B22", 1]]);
  expect(audit.cardDays).toBe(1);
});

test("o consumo divide só os km dos dias em que há abastecimento", () => {
  const audit = buildFuelAudit([covered, silent]);
  expect(audit.consumo.map((row) => [row.plate, row.sortValue])).toEqual([["AAA1A11", 10]]);
});
