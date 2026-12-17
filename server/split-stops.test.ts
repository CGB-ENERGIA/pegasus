import { expect, test } from "bun:test";
import type { Coordinate } from "../src/types";
import { mergeSplitParks, type Segment } from "./split-stops";
import { detectStops } from "./trackceo";

const t = (hhmm: string) => `2026-12-16 ${hhmm}:00`;
const BASE = { latitude: -3.68137, longitude: -45.39712 };
const park = (from: string, to: string, minutes: number, place = BASE): Segment => ({
  state: "park", startTime: t(from), endTime: t(to), distanceKm: 0, durationMinutes: minutes, start: place, end: place
});
const drive = (from: string, to: string, km: number): Segment => ({
  state: "drive", startTime: t(from), endTime: t(to), distanceKm: km, durationMinutes: 9, start: BASE, end: BASE
});

test("manobra de 40 m no pátio não corta a parada (RZR5J07, 16/12)", () => {
  const out = mergeSplitParks([park("07:14", "07:56", 42), drive("07:56", "08:05", 0.04), park("08:05", "08:17", 12, { latitude: -3.68136, longitude: -45.39707 })]);
  expect(out).toEqual([{ state: "park", startTime: t("07:14"), endTime: t("08:17"), distanceKm: 0, durationMinutes: 63, start: BASE, end: { latitude: -3.68136, longitude: -45.39707 } }]);
});

test("várias manobras seguidas continuam sendo uma parada só", () => {
  const out = mergeSplitParks([park("07:00", "07:20", 20), drive("07:20", "07:23", 0.05), park("07:23", "07:40", 17), drive("07:40", "07:42", 0.08), park("07:42", "08:30", 48)]);
  expect(out).toHaveLength(1);
  expect(out[0]).toMatchObject({ startTime: t("07:00"), endTime: t("08:30"), durationMinutes: 90 });
});

test("andou 390 m: são duas paradas", () => {
  const segments = [park("08:30", "08:48", 18, { latitude: -3.66817, longitude: -45.37089 }), drive("08:48", "08:49", 0.39), park("08:49", "09:13", 24, { latitude: -3.66937, longitude: -45.36769 })];
  expect(mergeSplitParks(segments)).toEqual(segments);
});

test("andou pouco mas terminou longe (sinal perdido): são duas paradas", () => {
  const segments = [park("08:49", "09:13", 24), drive("09:13", "09:22", 0.1), park("09:22", "11:46", 144, { latitude: -3.73146, longitude: -45.26669 })];
  expect(mergeSplitParks(segments)).toEqual(segments);
});

test("saiu, rodou e voltou ao mesmo lugar: são duas paradas", () => {
  const segments = [park("07:14", "07:56", 42), drive("07:56", "12:10", 34), park("12:10", "12:31", 21)];
  expect(mergeSplitParks(segments)).toEqual(segments);
});

const at = (minute: number, metersNorth: number, speed = 0): Coordinate => ({
  latitude: BASE.latitude + metersNorth / 111_320, longitude: BASE.longitude, timestamp: Date.parse("2026-12-16T07:00:00-03:00") + minute * 60_000, speed
});

test("ao vivo: manobra de 120 m no pátio não corta a parada", () => {
  const route = [at(0, 6000, 50), at(8, 3000, 50), at(14, 0), at(25, 0), at(56, 5), at(60, 120, 8), at(72, 125), at(80, 3000, 50), at(95, 9000, 50)];
  const stops = detectStops(route).filter((stop) => stop.kind === "stop");
  expect(stops).toHaveLength(1);
  expect(stops[0].durationMinutes).toBe(58);
});

test("ao vivo: ir a 900 m e voltar são duas paradas", () => {
  const route = [at(0, 6000, 50), at(14, 0), at(54, 0), at(58, 900, 30), at(62, 0, 30), at(66, 0), at(96, 0), at(104, 6000, 50)];
  expect(detectStops(route).filter((stop) => stop.kind === "stop").length).toBeGreaterThanOrEqual(1);
  expect(detectStops(route).filter((stop) => stop.kind === "stop").every((stop) => stop.durationMinutes < 70)).toBe(true);
});
