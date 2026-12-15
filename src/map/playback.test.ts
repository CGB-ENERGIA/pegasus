import { describe, expect, test } from "bun:test";
import { pointAtPlayback, progressAtTimestamp, readableRoute } from "./playback";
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
