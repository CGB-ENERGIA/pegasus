import { expect, test } from "bun:test";
import { formatDistance, letterOf, measure } from "./measure";

const base = { latitude: -3.6818, longitude: -45.39644 };
const norte = (meters: number) => ({ latitude: base.latitude + meters / 111_195, longitude: base.longitude });

test("com menos de dois alfinetes não há distância", () => {
  expect(measure([])).toEqual({ segments: [], totalMeters: 0 });
  expect(measure([base])).toEqual({ segments: [], totalMeters: 0 });
});

test("dois alfinetes: a distância de um ao outro", () => {
  const { segments, totalMeters } = measure([base, norte(2350)]);
  expect(segments).toHaveLength(1);
  expect(segments[0]).toMatchObject({ from: "A", to: "B" });
  expect(Math.abs(segments[0].meters - 2350)).toBeLessThan(5);
  expect(totalMeters).toBe(segments[0].meters);
});

test("três ou mais: cada trecho e o total somado", () => {
  const { segments, totalMeters } = measure([base, norte(1000), norte(1500)]);
  expect(segments.map((segment) => `${segment.from}-${segment.to}`)).toEqual(["A-B", "B-C"]);
  expect(Math.abs(totalMeters - 1500)).toBeLessThan(6);
});

test("letras dos alfinetes, inclusive depois do Z", () => {
  expect([0, 1, 25, 26, 27].map(letterOf)).toEqual(["A", "B", "Z", "AA", "AB"]);
});

test("em quilômetros: duas casas até 10 km, uma acima disso", () => {
  expect(formatDistance(2354, "km")).toBe("2,35 km");
  expect(formatDistance(480, "km")).toBe("0,48 km");
  expect(formatDistance(15_270, "km")).toBe("15,3 km");
});

test("em metros: inteiro, com separador de milhar", () => {
  expect(formatDistance(2354.4, "m")).toBe("2.354 m");
  expect(formatDistance(87.6, "m")).toBe("88 m");
});
