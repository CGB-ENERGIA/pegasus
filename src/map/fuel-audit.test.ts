import { expect, test } from "bun:test";
import type { FuelRefill, StopPoint, Vehicle } from "../types";
import { buildFuelAudit, explainedStops } from "./fuel-audit";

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

test("cartão com o carro no posto não é acusado, mesmo quando a parada foi rápida demais para virar parada", () => {
  const quiet = { ...covered, vehicles: [{ ...car("2026-12-14", "AAA1A11", 100), stops: [] }], refills: [] as FuelRefill[] };
  const of = (atStation?: boolean) => buildFuelAudit([{ ...quiet, refills: [{ ...refill("2026-12-14", "AAA1A11", 10), atStation }] }]);
  expect(of(true).unmatchedCount).toBe(0);
  // Os litros continuam no consumo.
  expect(of(true).consumo.map((row) => row.liters)).toEqual([10]);
  expect(of(undefined).semParada[0].placeName).toBe("Posto Joyce · sem parada no horário");
});

test("parada ao lado do posto que já tem explicação não é posto sem cartão", () => {
  const at12 = at("2026-12-14", "12:00");
  const audit = buildFuelAudit([{ ...covered, explained: new Map([["BBB2B22", new Set([at12])]]) }]);
  expect(audit.stationOnlyCount).toBe(0);
  expect(buildFuelAudit([{ ...covered, explained: new Map([["OUTRO", new Set([at12])]]) }]).stationOnlyCount).toBe(1);
});

test("o que explica a parada: base, almoço, descanso, apoio, oficina e onde o carro dorme", () => {
  const stop = (extra: Partial<StopPoint>, index: number) => ({ kind: "stop", timestamp: index, durationMinutes: 20, ...extra }) as StopPoint;
  const stops = [{ baseName: "Base" }, { meal: true }, { rest: true }, { support: true }, { workshop: {} as StopPoint["workshop"] }, { bed: "Hotel" }, { isHotelStop: true }, { isFuelStop: true }, {}].map(stop);
  expect([...explainedStops(stops)]).toEqual([0, 1, 2, 3, 4, 5, 6]);
});
