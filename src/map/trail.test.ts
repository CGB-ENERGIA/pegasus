import { describe, expect, test } from "bun:test";
import type { TrailPoint, Vehicle } from "../types";
import { TRAIL_MINUTES, extendTrail, trailFeatures, trailGradient, withTrails } from "./trail";

const MIN = 60_000;
const now = 1_000 * MIN;
const seen = (minute: number, latitude: number, extra: Partial<Vehicle> = {}) =>
  ({ id: "a", status: "moving", latitude, longitude: -45, lastUpdate: now + minute * MIN, ...extra }) as unknown as Vehicle;
const run = (steps: Vehicle[]) => steps.reduce<TrailPoint[]>((trail, vehicle) => extendTrail(trail, vehicle, vehicle.lastUpdate), []);

describe("caminho recente", () => {
  test("cada posição nova entra no fim do rastro", () => {
    expect(run([seen(0, -4), seen(1, -4.01), seen(2, -4.02)]).map(([, latitude]) => latitude)).toEqual([-4, -4.01, -4.02]);
  });

  test("a mesma posição lida de novo não repete, e o que passou do prazo sai", () => {
    expect(run([seen(0, -4), seen(0, -4)])).toHaveLength(1);
    const old = run([seen(0, -4), seen(1, -4.01), seen(2, -4.02), seen(3, -4.03)]);
    expect(extendTrail(old, seen(3, -4.03), now + (TRAIL_MINUTES + 2) * MIN + 1)).toHaveLength(1);
  });

  test("depois de um buraco de sinal ou de um salto impossível, o rastro recomeça: não inventa caminho", () => {
    expect(run([seen(0, -4), seen(1, -4.01), seen(8, -4.06)])).toHaveLength(1);
    expect(run([seen(0, -4), seen(1, -4.01), seen(2, -5)])).toHaveLength(1);
  });

  test("parado com o GPS oscilando não cria rastro", () => {
    expect(run([seen(0, -4), seen(1, -4.00005), seen(2, -4)])).toHaveLength(1);
  });

  test("o painel novo herda o rastro do anterior, veículo a veículo", () => {
    const first = withTrails(null, [seen(0, -4), seen(0, -7, { id: "b" })], now);
    const second = withTrails(first, [seen(1, -4.01), seen(0, -7, { id: "b" })], now + MIN);
    expect(second.map((vehicle) => vehicle.trail?.length ?? 0)).toEqual([2, 1]);
  });
});

describe("desenho", () => {
  const trail: TrailPoint[] = [[-45, -4, now], [-45, -4.01, now + MIN]];

  test("só quem está em movimento ganha rastro, e ele termina no veículo", () => {
    const [feature, ...rest] = trailFeatures([
      { status: "moving", latitude: -4.02, longitude: -45, trail },
      { status: "stopped", latitude: -4.02, longitude: -45, trail },
      { status: "moving", latitude: -4, longitude: -45, trail: trail.slice(0, 1) }
    ]);
    expect(rest).toHaveLength(0);
    expect(feature.geometry.coordinates.at(-1)).toEqual([-45, -4.02]);
  });

  test("a luz nasce transparente e as paradas da cor sobem sempre, em qualquer ponto do pulso", () => {
    for (const tone of ["dark", "light"] as const)
      for (let phase = -0.2; phase <= 1.2; phase += 0.05) {
        const [, , , ...stops] = trailGradient(tone, phase) as Array<number | string>;
        const places = stops.filter((_, index) => index % 2 === 0) as number[];
        expect(places[0]).toBe(0);
        expect(places.at(-1)).toBe(1);
        for (let i = 1; i < places.length; i += 1) expect(places[i]).toBeGreaterThan(places[i - 1]);
        expect(stops[1]).toMatch(/, 0\)$/);
      }
  });
});
