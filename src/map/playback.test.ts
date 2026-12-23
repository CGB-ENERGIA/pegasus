import { describe, expect, test } from "bun:test";
import { progressAtStop, pointAtPlayback, progressAtTimestamp, readableRoute } from "./playback";
import type { Coordinate } from "../types";

const route: Coordinate[] = [
  { latitude: -3.676048, longitude: -45.389554, timestamp: 1_000, speed: 0 },
  { latitude: -3.675505, longitude: -45.379717, timestamp: 1_000, speed: 40 },
  { latitude: -3.674424, longitude: -45.359202, timestamp: 99_000, speed: 40 },
  { latitude: -3.674424, longitude: -45.359202, timestamp: 73_927_000, speed: 0 }
];

describe("playback", () => {
  test("keeps the short trip visible instead of spending the animation on the overnight park", () => {
    const cleaned = readableRoute(route);
    const start = pointAtPlayback(cleaned, 0);
    const middle = pointAtPlayback(cleaned, 0.45);
    const arrived = pointAtPlayback(cleaned, 0.95);
    const end = pointAtPlayback(cleaned, 1);

    expect(start?.longitude).toBeCloseTo(-45.389554, 5);
    expect(middle?.moving).toBe(true);
    expect(middle!.longitude).toBeGreaterThan(-45.389554);
    expect(middle!.longitude).toBeLessThan(-45.359202);
    expect(arrived?.longitude).toBeCloseTo(-45.359202, 5);
    expect(arrived?.moving).toBe(false);
    expect(end?.longitude).toBeCloseTo(-45.359202, 5);
  });

  test("places a stop at the visual arrival, not at the wall-clock fraction", () => {
    const cleaned = readableRoute(route);
    const arrival = progressAtTimestamp(cleaned, 99_000);
    expect(arrival).toBeGreaterThan(0.8);
    expect(arrival).toBeLessThan(1);
    expect(progressAtTimestamp(cleaned, 1_000)).toBe(0);
  });
});

const T0 = Date.parse("2026-12-21T17:44:00-03:00");
const gps = (minute: number, longitude: number, gapBefore = false) => ({ latitude: -4.38, longitude, timestamp: T0 + minute * 60_000, speed: 40, ...(gapBefore ? { gapBefore } : {}) });
const mark = (kind: "stop" | "jump", minute: number, longitude: number, durationMinutes = 0) => ({ kind, latitude: -4.38, longitude, timestamp: T0 + minute * 60_000, durationMinutes });
const lands = (route: Parameters<typeof progressAtStop>[0], stop: Parameters<typeof progressAtStop>[1]) => pointAtPlayback(route, progressAtStop(route, stop))?.longitude;

test("salto de GPS: o carro vai para onde o sinal voltou, mesmo com horários repetidos", () => {
  // Três registros no mesmo minuto; o salto é o último deles.
  const route = [gps(-10, -45.2), gps(0, -45.15), gps(0, -45.14), gps(0, -45.08, true), gps(8, -45.02)];
  expect(lands(route, mark("jump", 0, -45.08))).toBeCloseTo(-45.08, 4);
  expect(lands([gps(-10, -45.2), gps(0, -45.08, true)], mark("jump", 0, -45.08))).toBeCloseTo(-45.08, 4);
});

test("parada continua no horário da chegada quando o carro já está nela", () => {
  const route = [gps(-10, -45.2), gps(0, -45.1), gps(60, -45.1), gps(70, -45.05)];
  const stop = mark("stop", 0, -45.1, 60);
  expect(progressAtStop(route, stop)).toBe(progressAtTimestamp(route, stop.timestamp));
});

test("sem registro perto do ponto, vale o horário", () => {
  const route = [gps(-10, -45.2), gps(0, -45.1), gps(70, -45.05)];
  expect(progressAtStop(route, mark("stop", 0, -46))).toBe(progressAtTimestamp(route, T0));
});
