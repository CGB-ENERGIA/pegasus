import { expect, test } from "bun:test";
import type { StopPoint } from "../types";
import type { TimelineEntry } from "./last-signal";
import { currentPoint, playbackPoints, resumeFrom } from "./playback-points";

const T = Date.parse("2026-12-22T07:00:00-03:00");
const min = 60_000;
const at = (minute: number, longitude: number) => ({ latitude: -4, longitude, timestamp: T + minute * min, speed: 40 });
const route = [at(0, -44), at(10, -44.02), at(70, -44.02), at(80, -44.04)];
const point = (kind: StopPoint["kind"], minute: number, extra: Partial<StopPoint> = {}): StopPoint => ({
  index: 0, kind, latitude: -4, longitude: -44, timestamp: T + minute * min, durationMinutes: 0, label: "", title: "", ...extra
});
const event = (role: "start" | "stop" | "end" | "rest" | "other", stop: StopPoint, number: number | null = null): TimelineEntry =>
  ({ kind: "event", item: { point: stop, role, number } });

test("pausado retoma de onde parou; do começo só quando nunca tocou ou já acabou", () => {
  expect(resumeFrom(true, 0.4)).toBe(0.4);
  expect(resumeFrom(false, 1)).toBe(0);
  expect(resumeFrom(false, 0.4)).toBe(0);
  expect(resumeFrom(true, 1)).toBe(0);
});

test("os pontos são início, paradas, fim e última posição, cada um no seu lugar da barra", () => {
  const entries: TimelineEntry[] = [
    event("start", point("start", 0)),
    { kind: "leg", from: T, to: T + 10 * min, km: 2, onlyLeg: false },
    event("stop", point("stop", 10, { durationMinutes: 60 }), 1),
    event("rest", point("stop", 75, { durationMinutes: 5 })),
    { kind: "signal", signal: { timestamp: T + 80 * min, latitude: -4, longitude: -44.04, silent: false } as never }
  ];
  const points = playbackPoints(entries, route);
  expect(points.map((item) => item.title)).toEqual(["Início", "Ponto 1", "Última posição"]);
  expect(points[0].at).toBe(0);
  expect(points[1].at).toBeGreaterThan(0);
  expect(points[1].at).toBeLessThan(1);
  expect(points[1].minutes).toBe(60);
  expect(points[2].at).toBe(1);
});

test("parada em base, posto ou hotel é chamada pelo nome do lugar", () => {
  const entries = [
    event("stop", point("stop", 10, { durationMinutes: 30, baseName: "Base Bacabal" }), 1),
    event("stop", point("stop", 20, { durationMinutes: 30, isFuelStop: true, fuelStationName: "Ipiranga" }), 2),
    event("stop", point("stop", 30, { durationMinutes: 30, isHotelStop: true }), 3),
    event("end", point("end", 80))
  ];
  expect(playbackPoints(entries, route).map((item) => item.title)).toEqual(["Base Bacabal", "Posto · Ipiranga", "Hotel", "Fim"]);
});

test("sem percurso não há pontos; o ponto atual é o último já alcançado", () => {
  expect(playbackPoints([event("start", point("start", 0))], [])).toEqual([]);
  const points = [{ at: 0 }, { at: 0.5 }, { at: 1 }];
  expect(currentPoint(points, 0)).toBe(0);
  expect(currentPoint(points, 0.7)).toBe(1);
  expect(currentPoint(points, 1)).toBe(2);
});

test("quem não saiu da última parada continua nela: o tempo vai até o último sinal, como no histórico", () => {
  const signal = (minute: number, longitude: number, speed = 0) => ({ kind: "signal", signal: { timestamp: T + minute * min, latitude: -4, longitude, speed, silent: true } as never }) as TimelineEntry;
  const stopped = event("stop", point("stop", 10, { durationMinutes: 21, longitude: -44.02 }), 1);
  const leg: TimelineEntry = { kind: "leg", from: T + 31 * min, to: T + 80 * min, km: 3, onlyLeg: false };
  const minutes = (entries: TimelineEntry[]) => playbackPoints(entries, route)[0].minutes;
  expect(minutes([stopped, signal(91, -44.02)])).toBe(81);
  expect(minutes([stopped, leg, signal(91, -44.02)])).toBe(21);
  expect(minutes([stopped, signal(91, -44.2)])).toBe(21);
  expect(minutes([stopped, signal(91, -44.02, 40)])).toBe(21);
});
