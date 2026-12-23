import { expect, test } from "bun:test";
import type { Coordinate, StopPoint } from "../types";
import { shortStops } from "./short-stops";

const at = (clock: string) => Date.parse(`2026-12-21T${clock}-03:00`);
/** Um milésimo de grau de latitude são 111 m. */
const gps = (clock: string, latitude: number, speed = 40): Coordinate => ({ latitude, longitude: -45, timestamp: at(clock), speed });
const stop = (clock: string, durationMinutes: number, latitude: number): StopPoint => ({ index: 1, kind: "stop", latitude, longitude: -45, timestamp: at(clock), durationMinutes, label: "", title: "" });
const found = (route: Coordinate[], stops: StopPoint[] = [], workday: { start: number; end: number | null } | null = null) =>
  shortStops(route, stops, workday).map((item) => [new Date(item.timestamp - 3 * 3_600_000).toISOString().slice(11, 16), item.durationMinutes]);
/** Rodando, parado `minutes` às 09:00 e rodando de novo. */
const pause = (left: string) => [gps("08:50:00", -4), gps("09:00:00", -4.1, 0), gps(left, -4.1, 0), gps("09:30:00", -4.2)];

test("parada de 10 minutos no meio da rota aparece", () => {
  expect(found(pause("09:10:00"))).toEqual([["09:00", 10]]);
  expect(shortStops(pause("09:10:00"), [], null)[0]).toMatchObject({ kind: "stop", brief: true, latitude: -4.1 });
});

test("vai de 5 a 14 minutos: menos é trânsito, mais já é um ponto", () => {
  expect(found(pause("09:04:50"))).toEqual([]);
  expect(found(pause("09:05:00"))).toEqual([["09:00", 5]]);
  expect(found(pause("09:14:50"))).toEqual([["09:00", 14]]);
  expect(found(pause("09:15:00"))).toEqual([]);
});

test("o rastreador só volta a enviar quando o carro já andou um pouco: a parada vale até ali", () => {
  expect(found([gps("08:50:00", -4), gps("09:00:00", -4.1, 0), gps("09:10:00", -4.1011), gps("09:30:00", -4.2)])).toEqual([["09:00", 10]]);
});

test("perda de sinal não é parada: o carro reapareceu longe", () => {
  // Ao vivo: silêncio de 10 min e o próximo ponto a 11 km.
  expect(found([gps("09:00:00", -4.1), gps("09:10:00", -4.2), gps("09:30:00", -4.3)])).toEqual([]);
  // Nos dias guardados o silêncio vem como um ponto parado que "anda" 11 km no mesmo segundo.
  expect(found([gps("09:00:00", -4.1), gps("09:10:00", -4.1, 0), gps("09:10:00", -4.2), gps("09:30:00", -4.3)])).toEqual([]);
});

test("manobra colada numa parada maior é a mesma parada", () => {
  const route = pause("09:10:00");
  expect(found(route, [stop("09:12:00", 60, -4.1005)])).toEqual([]);
  // No mesmo lugar, mas horas depois, é outra parada.
  expect(found(route, [stop("14:00:00", 60, -4.1005)])).toEqual([["09:00", 10]]);
  expect(found(route, [stop("09:20:00", 60, -4.15)])).toEqual([["09:00", 10]]);
});

test("só conta o que aconteceu dentro da jornada", () => {
  const route = pause("09:10:00");
  expect(found(route, [], { start: at("08:00:00"), end: null })).toEqual([["09:00", 10]]);
  expect(found(route, [], { start: at("09:12:00"), end: null })).toEqual([]);
  expect(found(route, [], { start: at("06:00:00"), end: at("08:55:00") })).toEqual([]);
});

test("percurso vazio ou de um ponto não tem parada", () => {
  expect(found([])).toEqual([]);
  expect(found([gps("09:00:00", -4)])).toEqual([]);
});
