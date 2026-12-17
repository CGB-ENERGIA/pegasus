import { expect, test } from "bun:test";
import type { StopPoint } from "../src/types";
import { markWorkday } from "../src/map/workday";
import { lastKnownBefore, markMorningArrival } from "./morning-arrival";

const at = (hhmm: string, day = "2026-12-16") => Date.parse(`${day}T${hhmm}:00-03:00`);
const BASE = { latitude: -3.68161, longitude: -45.39647 };
const A_900M = { latitude: -3.67607, longitude: -45.39094 };
const stop = (from: string, to: string, extra: Partial<StopPoint> = {}): StopPoint => ({
  index: 1, kind: "stop", ...BASE, timestamp: at(from), durationMinutes: Math.round((at(to) - at(from)) / 60_000), label: "1", title: "Parada", ...extra
});
const lastNight = (place: typeof BASE) => ({ ...place, timestamp: at("21:30", "2026-12-15") });

test("passou a noite em outro lugar: a parada da manhã é marcada como chegada", () => {
  const [first] = markMorningArrival([stop("07:22", "07:53")], "2026-12-16", lastNight(A_900M));
  expect(first.sleptElsewhere).toBe(true);
});

test("passou a noite no mesmo lugar: nada muda", () => {
  const stops = [stop("07:22", "07:53")];
  expect(markMorningArrival(stops, "2026-12-16", lastNight(BASE))).toEqual(stops);
});

test("sem sinal da noite anterior, ou sinal velho demais: nada muda", () => {
  const stops = [stop("07:22", "07:53")];
  expect(markMorningArrival(stops, "2026-12-16", null)).toEqual(stops);
  expect(markMorningArrival(stops, "2026-12-16", { ...A_900M, timestamp: at("10:00", "2026-12-13") })).toEqual(stops);
});

test("parada que começou na noite anterior ou de madrugada continua sendo pernoite", () => {
  const overnight = [stop("07:22", "07:53", { timestamp: at("18:57", "2026-12-15"), stayMinutes: 727 })];
  expect(markMorningArrival(overnight, "2026-12-16", lastNight(A_900M))).toEqual(overnight);
  const dawn = [stop("02:10", "07:30")];
  expect(markMorningArrival(dawn, "2026-12-16", lastNight(A_900M))).toEqual(dawn);
});

test("só a primeira parada do dia é avaliada", () => {
  const stops = [stop("07:22", "07:53"), stop("09:00", "10:00")];
  expect(markMorningArrival(stops, "2026-12-16", lastNight(A_900M)).map((s) => s.sleptElsewhere ?? false)).toEqual([true, false]);
});

test("acha o último sinal antes do dia, nos trechos do veículo", () => {
  const segments = [
    { startTime: "2026-12-15 17:47:00", endTime: "2026-12-15 20:40:00", start: BASE, end: BASE },
    { startTime: "2026-12-15 21:24:00", endTime: "2026-12-15 21:30:00", start: BASE, end: A_900M },
    { startTime: "2026-12-16 07:22:00", endTime: "2026-12-16 07:54:00", start: BASE, end: BASE }
  ];
  expect(lastKnownBefore(segments, "2026-12-16")).toEqual({ ...A_900M, timestamp: at("21:30", "2026-12-15") });
  expect(lastKnownBefore(segments, "2026-12-15")).toBeNull();
});

test("SNQ1J62: a jornada começa às 07:22 e a parada na base conta como trabalho", () => {
  const stops = markMorningArrival([
    stop("07:22", "07:53"),
    stop("08:02", "17:50", { latitude: -3.73 }),
    { ...stop("18:30", "18:30"), kind: "end", latitude: -3.66725, longitude: -45.38427, durationMinutes: 0 }
  ], "2026-12-16", lastNight(A_900M));
  const out = markWorkday(stops, { day: "2026-12-16", now: at("12:00", "2026-12-20"), moved: true, route: [] });
  expect(out.workday).toEqual({ start: at("07:22"), end: at("18:30"), minutes: 668, arrived: true });
  expect(out.stops[0].rest).toBeFalsy();
});

test("se o carro rodou antes da primeira parada, é o primeiro sinal do dia que chegou, não a parada", () => {
  const start: StopPoint = { index: 1, kind: "start", ...A_900M, timestamp: at("08:23"), durationMinutes: 0, label: "1", title: "Início" };
  const [first, second] = markMorningArrival([start, stop("09:55", "10:39", { latitude: -3.7 })], "2026-12-16", lastNight(BASE));
  expect([first.sleptElsewhere, second.sleptElsewhere]).toEqual([true, undefined]);
});

test("início colado na meia-noite não é chegada de manhã", () => {
  const start: StopPoint = { index: 1, kind: "start", ...A_900M, timestamp: at("00:00"), durationMinutes: 0, label: "1", title: "Início" };
  expect(markMorningArrival([start], "2026-12-16", lastNight(BASE))).toEqual([start]);
});
