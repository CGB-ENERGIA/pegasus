import { expect, test } from "bun:test";
import type { StopPoint } from "../types";
import { annotateStopsWithBases, BASES, nearestBase } from "./bases";

const stop = (latitude: number, longitude: number, extra: Partial<StopPoint> = {}): StopPoint => ({
  index: 1, kind: "stop", latitude, longitude, timestamp: 0, durationMinutes: 40, label: "1", title: "Parada", ...extra
});

test("existem as seis bases", () => {
  expect(BASES.map((base) => base.name).sort()).toEqual(["Bacabal", "Barra do Corda", "Itapecuru Mirim", "Pedreiras", "Presidente Dutra", "Santa Inês"]);
});

test("parada no pátio é parada na base, até 300 m", () => {
  expect(nearestBase(-3.68161, -45.39647)?.name).toBe("Santa Inês");
  expect(nearestBase(-3.6818 + 0.0024, -45.39644)?.name).toBe("Santa Inês");
  expect(nearestBase(-3.6818 + 0.0036, -45.39644)).toBeNull();
});

test("a parada recebe o nome da base e deixa de ser posto ou hotel por proximidade", () => {
  const [out] = annotateStopsWithBases([stop(-3.6818, -45.39644, { isHotelStop: true, hotelName: "Vizinho", isFuelStop: true, fuelStationName: "Vizinho" })], "STI");
  expect(out).toMatchObject({ baseName: "Base Santa Inês", isHotelStop: false, hotelName: null, isFuelStop: false, fuelStationName: null });
});

test("carro de uma base parado em outra é identificado", () => {
  expect(annotateStopsWithBases([stop(-4.57552, -44.60502)], "BCB")[0].baseName).toBe("Base Pedreiras (outra base)");
});

test("sem base cadastrada, ou base TODAS, não chama de outra base", () => {
  expect(annotateStopsWithBases([stop(-4.57552, -44.60502)], undefined)[0].baseName).toBe("Base Pedreiras");
  expect(annotateStopsWithBases([stop(-4.57552, -44.60502)], "TODAS")[0].baseName).toBe("Base Pedreiras");
});

test("abastecimento confirmado pelo cartão continua sendo abastecimento", () => {
  const card = stop(-3.6818, -45.39644, { isFuelStop: true, fuelRefillId: "r1" });
  expect(annotateStopsWithBases([card], "STI")[0]).toBe(card);
});

test("longe das bases, início, fim e ponto do relatório não mudam", () => {
  const items = [stop(-4.9, -43.1), stop(-3.6818, -45.39644, { kind: "end" }), stop(-3.6818, -45.39644, { anchor: true })];
  expect(annotateStopsWithBases(items, "STI")).toEqual(items);
});
