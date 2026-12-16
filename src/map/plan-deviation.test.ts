import { expect, test } from "bun:test";
import { distanceToRouteMeters, planDeviation } from "./plan-deviation";
import type { Coordinate, PlannedWork } from "../types";

const pt = (latitude: number, longitude: number): Coordinate => ({ latitude, longitude, timestamp: 0, speed: 30 });
// trajeto de norte a sul, na longitude -45
const route = [pt(-3.0, -45), pt(-3.1, -45), pt(-3.2, -45)];
const work = (id: number, latitude: number | null, longitude: number | null): PlannedWork =>
  ({ id, order: id, time: null, status: "PROGRAMADA", kind: null, category: null, pep: null, note: null, city: null, latitude, longitude, points: [] });

test("ponto sobre o trajeto está a zero metros", () => {
  expect(distanceToRouteMeters(route, -3.05, -45)).toBeLessThan(1);
});

test("ponto a ~5 km do trajeto está a ~5 km", () => {
  // 0,045° de longitude a -3° ≈ 5 km
  const d = distanceToRouteMeters(route, -3.05, -45.045);
  expect(d).toBeGreaterThan(4500);
  expect(d).toBeLessThan(5500);
});

test("sem trajeto não há como medir", () => {
  expect(distanceToRouteMeters([], -3, -45)).toBeNull();
});

test("conta programações longe do trajeto e a maior distância", () => {
  const works = [work(1, -3.05, -45), work(2, -3.15, -45.1), work(3, null, null)];
  const res = planDeviation(route, works, 2000);
  expect(res.checked).toBe(2);
  expect(res.far).toBe(1);
  expect(res.maxMeters!).toBeGreaterThan(8000);
});

test("equipe sem trajeto ou sem programação com coordenada não entra", () => {
  expect(planDeviation([], [work(1, -3, -45)], 2000).checked).toBe(0);
  expect(planDeviation(route, [work(1, null, null)], 2000).checked).toBe(0);
});
