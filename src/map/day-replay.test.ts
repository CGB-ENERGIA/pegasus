import { expect, test } from "bun:test";
import type { Coordinate, StopPoint } from "../types";
import { nextHold, replayMarks, replayMoment, replayProgress } from "./day-replay";

const DAY = "2026-12-22";
const at = (clock: string) => Date.parse(`${DAY}T${clock}:00-03:00`);
const point = (clock: string, latitude: number, speed = 40, gapBefore = false) => ({ timestamp: at(clock), latitude, longitude: -44, speed, ...(gapBefore ? { gapBefore } : {}) }) as Coordinate;
const stop = (clock: string, minutes: number, latitude: number, extra: Partial<StopPoint> = {}) => ({ timestamp: at(clock), durationMinutes: minutes, latitude, longitude: -44, kind: "stop", index: 0, ...extra }) as StopPoint;

// Sai da base, para 20 min em serviço, almoça num posto e volta.
const route = [point("08:00", -4), point("08:30", -4.2), point("08:50", -4.2, 0), point("12:05", -4.4), point("13:12", -4.4, 0), point("14:00", -4)];
const stops = [stop("07:00", 60, -4, { baseName: "Base Bacabal", rest: true }), stop("08:30", 20, -4.2), stop("12:05", 67, -4.4, { isFuelStop: true, fuelStationName: "Posto Peritoró" }), stop("14:00", 90, -4, { baseName: "Base Bacabal", rest: true })];
const trace = { day: DAY, route, stops };
const nowhere = () => null;
const now = (clock: string, latitude: number, place: () => string | null = nowhere) => replayMoment(trace, replayProgress(route, { at: at(clock), latitude, longitude: -44, minutes: 1 }), place);

test("em cada parada diz o que é e até quando, inclusive as que não são serviço", () => {
  expect(now("08:30", -4.2)).toEqual({ time: "08:30", text: "Parada de serviço até 08:50", stopAt: at("08:30") });
  expect(now("12:05", -4.4)).toEqual({ time: "12:05", text: "Posto Peritoró até 13:12", stopAt: at("12:05") });
  // Com cidade por perto, ela vai junto: é o que responde "o carro foi até lá?". A base já diz onde fica.
  expect(now("12:05", -4.4, () => "Peritoró")?.text).toBe("Posto Peritoró até 13:12");
  expect(now("08:30", -4.2, () => "Alto Alegre do Maranhão")?.text).toBe("Parada de serviço em Alto Alegre do Maranhão até 08:50");
  expect(replayMoment(trace, 1, () => "Bacabal")?.text).toBe("Base Bacabal");
  expect(replayMoment(trace, 1, nowhere)).toMatchObject({ time: "14:00", text: "Base Bacabal" });
});

test("almoço, parada curta, rodando e sem sinal", () => {
  expect(replayMoment({ ...trace, stops: [stop("12:05", 67, -4.4, { meal: true })] }, replayProgress(route, { at: at("12:05"), latitude: -4.4, longitude: -44 }), nowhere)?.text).toBe("Almoço até 13:12");
  expect(replayMoment({ ...trace, stops: [stop("08:30", 8, -4.2)] }, replayProgress(route, { at: at("08:30"), latitude: -4.2, longitude: -44 }), nowhere)?.text).toBe("Parada curta até 08:38");
  expect(replayMoment(trace, 0.1, nowhere)?.text).toBe("Rodando");
  expect(replayMoment(trace, 0.1, () => "a 7 km de Peritoró")?.text).toBe("Rodando a 7 km de Peritoró");
  const gap = [point("08:00", -4), point("08:10", -4.1), point("10:00", -4.6, 40, true), point("10:30", -4.7)];
  // No salto o carro fica onde sumiu até o sinal voltar.
  expect(replayMoment({ day: DAY, route: gap, stops: [] }, 11.3 / 22.6, nowhere)?.text).toBe("Sem sinal até 10:00");
});

test("as marcas da barra são as paradas, na ordem, e o clique leva ao mesmo lugar", () => {
  const marks = replayMarks(trace);
  expect(marks).toHaveLength(2);
  expect(marks[0].at).toBeLessThan(marks[1].at);
  expect(marks[1].at).toBe(replayProgress(route, { at: at("12:05"), latitude: -4.4, longitude: -44, minutes: 67 }));
});

test("o carro descansa na próxima parada do caminho, sem ficar preso nela", () => {
  const holds = [0.2, 0.21, 0.6];
  expect([nextHold(holds, 0.1, 0.15), nextHold(holds, 0.19, 0.25), nextHold(holds, 0.2, 0.25), nextHold(holds, 0.21, 0.25), nextHold(holds, 0.5, 0.6)]).toEqual([null, 0.2, 0.21, null, 0.6]);
});

test("sem percurso não há o que reproduzir", () => {
  expect(replayMoment({ day: DAY, route: [], stops: [] }, 0.5)).toBeNull();
  expect(replayMarks({ day: DAY, route: [route[0]], stops })).toEqual([]);
});
