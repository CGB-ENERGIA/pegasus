import { expect, test } from "bun:test";
import type { StopPoint } from "../types";
import { annotateStopsWithBases, baseMarkers, BASES, baseStopLabel, nearestBase } from "./bases";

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

const at = (hhmm: string) => Date.parse(`2026-12-16T${hhmm}:00-03:00`);
const STI = BASES.find((base) => base.code === "STI")!;
const naBase = (from: string, minutes: number, extra: Partial<StopPoint> = {}) =>
  stop(STI.latitude, STI.longitude, { timestamp: at(from), durationMinutes: minutes, baseName: "Base Santa Inês", ...extra });

test("sem veículo selecionado: um pino por base, só com o nome", () => {
  const markers = baseMarkers(BASES, []);
  expect(markers).toHaveLength(6);
  expect(markers.map((marker) => marker.label)).toContain("Base Santa Inês");
});

test("com duas paradas na mesma base: continua um pino, com o total", () => {
  const markers = baseMarkers(BASES, [naBase("07:24", 42), naBase("16:10", 21)]);
  expect(markers).toHaveLength(6);
  expect(markers.find((marker) => marker.base.code === "STI")!.label).toBe("Base Santa Inês\n1h03 · 2 paradas");
  expect(markers.find((marker) => marker.base.code === "BCB")!.label).toBe("Base Bacabal");
});

test("uma parada curta fica em minutos, no singular", () => {
  expect(baseMarkers([STI], [naBase("07:24", 34)])[0].label).toBe("Base Santa Inês\n34 min · 1 parada");
});

test("o pernoite não entra no total; sozinho, aparece como descanso", () => {
  expect(baseMarkers([STI], [naBase("07:24", 42), naBase("19:00", 600, { rest: true })])[0].label).toBe("Base Santa Inês\n42 min · 1 parada");
  expect(baseMarkers([STI], [naBase("19:00", 600, { rest: true })])[0].label).toBe("Base Santa Inês\nDescanso");
});

test("com a camada desligada, só aparece a base onde o veículo parou", () => {
  expect(baseMarkers([], [naBase("07:24", 42)]).map((marker) => marker.base.code)).toEqual(["STI"]);
  expect(baseMarkers([], [])).toEqual([]);
});

test("texto da bolinha: chegada, saída e duração", () => {
  expect(baseStopLabel(naBase("07:24", 42), "America/Fortaleza")).toBe("07:24 às 08:06 · 42 min");
  expect(baseStopLabel(naBase("19:00", 135, { rest: true }), "America/Fortaleza")).toBe("Descanso · 19:00 às 21:15");
  expect(baseStopLabel(naBase("08:00", 90, { durationMinutes: 60, stayMinutes: 90 }), "America/Fortaleza")).toBe("08:00 às 09:30 · 1h00");
});

test("a área da base tem 150 m por padrão", () => {
  expect(baseMarkers([STI], [])[0].radiusM).toBe(150);
  expect(baseMarkers([STI], [naBase("07:24", 42)])[0].radiusM).toBe(150);
});

test("a área cresce para cobrir a parada mais afastada do veículo, com folga", () => {
  const longe = naBase("07:24", 42, { latitude: STI.latitude + 0.0018 });
  const { radiusM } = baseMarkers([STI], [longe])[0];
  expect(radiusM).toBeGreaterThan(225);
  expect(radiusM).toBeLessThan(255);
});

test("ao passar o mouse na área aparecem os horários das paradas, em ordem", () => {
  const stops = [naBase("16:10", 21), naBase("07:24", 42)];
  expect(baseMarkers([STI], stops, "America/Fortaleza")[0].details).toEqual(["07:24 às 08:06 · 42 min", "16:10 às 16:31 · 21 min"]);
  expect(baseMarkers([STI], [], "America/Fortaleza")[0].details).toEqual([]);
});
