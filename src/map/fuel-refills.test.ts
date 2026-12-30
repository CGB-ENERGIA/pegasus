import { expect, test } from "bun:test";
import type { FuelRefill, StopPoint, Vehicle } from "../types";
import { buildFuelAudit } from "./fuel-audit";
import { annotateStopsWithRefills, fuelings, fuelLiters, refillInsightsByPlate, refillText } from "./fuel-refills";

const at = (clock: string) => Date.parse(`2026-12-29T${clock}:00-03:00`);
const refill = (id: string, clock: string, liters: number, extra: Partial<FuelRefill> = {}): FuelRefill => ({
  id, plate: "ROU7A73", timestamp: at(clock), day: "2026-12-29", liters, pricePerLiter: 7, totalValue: liters * 7, fuelType: "DIESEL S-10 COMUM", stationName: "POSTO TESTE", stationCode: "1", city: null, state: null, address: null, driver: null, odometer: null, ...extra
});
const arla = (id: string, clock: string, liters = 6.69, extra: Partial<FuelRefill> = {}) => refill(id, clock, liters, { fuelType: "Arla 32", ...extra });
const stop = (clock: string, minutes: number, extra: Partial<StopPoint> = {}): StopPoint => ({ index: 1, kind: "stop", latitude: -4.1, longitude: -44, timestamp: at(clock), durationMinutes: minutes, label: "", title: "Parada", ...extra });
/** O ROU7A73 em 29/12: 130,84 L de diesel e, dois minutos depois, 6,69 L de Arla. */
const BOTH = [refill("diesel", "07:57", 130.84), arla("arla", "07:59")];

test("diesel e Arla na mesma parada aparecem os dois, e o Arla não esconde o diesel", () => {
  const [marked] = annotateStopsWithRefills([stop("08:02", 54)], BOTH);
  expect(marked).toMatchObject({ isFuelStop: true, fuelLiters: 130.84, arlaLiters: 6.69, fuelRefillId: "diesel", fuelRefillIds: ["diesel", "arla"], fuelType: "DIESEL S-10 COMUM", title: "Abastecimento · 54 min · 130,8 L" });
  expect(refillText(marked)).toBe("Abasteceu 130,8 L e 6,7 L de Arla");
});

test("o segundo passado no cartão, no mesmo posto, soma no mesmo abastecimento", () => {
  const [marked] = annotateStopsWithRefills([stop("08:02", 54)], [refill("a", "08:05", 100), refill("b", "08:12", 40)]);
  expect(marked.fuelLiters).toBe(140);
  expect(marked.arlaLiters).toBeUndefined();
  expect(refillText(marked)).toBe("Abasteceu 140 L");
});

test("só Arla: diz que foi Arla, e não conta litro de combustível", () => {
  const [marked] = annotateStopsWithRefills([stop("08:02", 20)], [arla("arla", "08:05", 10)]);
  expect([marked.isFuelStop, marked.fuelLiters, marked.arlaLiters]).toEqual([true, 0, 10]);
  expect(refillText(marked)).toBe("10 L de Arla");
  expect(refillText(stop("08:02", 20))).toBeNull();
});

test("outro posto, ou mais de 30 min depois, é outro abastecimento", () => {
  expect(fuelings([refill("a", "08:00", 10), refill("b", "08:10", 10, { stationCode: "2" }), refill("c", "09:00", 10), refill("d", "08:00", 10, { plate: "OUTRO11" })]).map(({ ids }) => ids)).toEqual([["a"], ["d"], ["b"], ["c"]]);
  const stops = annotateStopsWithRefills([stop("08:00", 15), stop("09:00", 15)], [refill("a", "08:02", 10), refill("c", "09:02", 20)]);
  expect(stops.map((item) => item.fuelLiters)).toEqual([10, 20]);
});

test("o Arla fica fora dos litros do rendimento, mas não do gasto", () => {
  expect(fuelLiters(BOTH[0])).toBe(130.84);
  expect(fuelLiters(BOTH[1])).toBe(0);
  const vehicle = {
    id: "1", plate: "ROU7A73", name: "MA-PDT-T001M", status: "stopped", distanceTodayKm: 1308.4, movingMinutes: 60,
    route: [{ latitude: -4, longitude: -44, timestamp: at("07:00"), speed: 40 }, { latitude: -4.3, longitude: -44, timestamp: at("17:00"), speed: 40 }], stops: [stop("08:02", 54)]
  } as unknown as Vehicle;
  const audit = buildFuelAudit([{ day: "2026-12-29", vehicles: [vehicle], refills: BOTH, stations: [] }]);
  expect(audit.fleetKmPerLiter).toBeCloseTo(10, 5);
  // Os dois casaram com a parada: nenhum sobra como abastecimento sem parada.
  expect(audit.unmatchedCount).toBe(0);
  const [insight] = refillInsightsByPlate(BOTH, [vehicle]);
  expect([insight.stopCount, insight.liters]).toEqual([1, 130.84]);
});

test("sem parada no GPS, diesel e Arla são um abastecimento só na lista de conferência", () => {
  const vehicle = { id: "1", plate: "ROU7A73", name: "T", status: "stopped", distanceTodayKm: 50, movingMinutes: 60, route: [{ latitude: -4, longitude: -44, timestamp: at("07:00"), speed: 40 }, { latitude: -4.3, longitude: -44, timestamp: at("17:00"), speed: 40 }], stops: [] } as unknown as Vehicle;
  const list = (refills: FuelRefill[]) => buildFuelAudit([{ day: "2026-12-29", vehicles: [vehicle], refills, stations: [] }]);
  const both = list(BOTH);
  expect([both.unmatchedCount, both.semParada[0].liters, both.semParada[0].events.length]).toEqual([1, 130.84, 1]);
  expect(both.semParada[0].events[0].placeName).toBe("POSTO TESTE · sem parada no horário");
  const only = list([arla("arla", "08:00", 10)]);
  expect([only.unmatchedCount, only.semParada[0].metricLabel]).toEqual([1, "10 L de Arla"]);
  // Placa que o rastreador não conhece segue a mesma regra.
  expect(buildFuelAudit([{ day: "2026-12-29", vehicles: [], refills: BOTH, stations: [] }]).unmatchedCount).toBe(1);
});
