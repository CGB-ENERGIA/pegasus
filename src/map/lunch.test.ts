import { expect, test } from "bun:test";
import { compactLunchTrips, lunchKm, lunchTrips } from "./lunch";

const DAY = "2026-12-14";
const at = (hhmm: string) => Date.parse(`${DAY}T${hhmm}:00-03:00`);
// n pontos, um por minuto, andando para o norte a `stepDeg` por passo (0,0009° ≈ 100 m)
const trip = (start: string, n: number, stepDeg: number, speed = 30) =>
  Array.from({ length: n }, (_, i) => ({
    latitude: -4 + i * stepDeg,
    longitude: -45,
    timestamp: at(start) + i * 60_000,
    speed
  }));

test("trecho de ~3 km dentro da janela entra", () => {
  const trips = lunchTrips(trip("12:00", 30, 0.0009), DAY); // 29 passos x ~100 m = ~2,9 km
  expect(trips).toHaveLength(1);
  expect(lunchKm(trips)).toBeGreaterThanOrEqual(2);
});

test("trecho de ~1 km não entra", () => {
  expect(lunchTrips(trip("12:00", 10, 0.0009), DAY)).toHaveLength(0);
});

test("fora de 11h–14h não entra", () => {
  expect(lunchTrips(trip("15:00", 30, 0.0009), DAY)).toHaveLength(0);
  expect(lunchTrips(trip("08:00", 30, 0.0009), DAY)).toHaveLength(0);
});

test("lacuna de 20 min separa dois trechos", () => {
  const a = trip("11:10", 25, 0.0009);
  const b = trip("11:55", 25, 0.0009).map((p) => ({ ...p, latitude: p.latitude + 1 }));
  expect(lunchTrips([...a, ...b], DAY)).toHaveLength(2);
});

test("ponto com gapBefore abre um trecho novo", () => {
  const a = trip("11:10", 25, 0.0009);
  const b = trip("11:35", 25, 0.0009).map((p, i) => ({ ...p, latitude: p.latitude + 0.05, gapBefore: i === 0 }));
  expect(lunchTrips([...a, ...b], DAY)).toHaveLength(2);
});

test("recorta o que passa de 14h", () => {
  const trips = lunchTrips(trip("13:30", 60, 0.0009), DAY); // 30 pontos (~2,9 km) cabem antes das 14h
  expect(trips).toHaveLength(1);
  expect(trips.every((t) => t.every((p) => p.timestamp < at("14:00")))).toBe(true);
});

test("dia diferente não entra", () => {
  expect(lunchTrips(trip("12:00", 30, 0.0009), "2026-12-13")).toHaveLength(0);
});

test("pontos parados nas pontas não contam como deslocamento", () => {
  const parado = trip("11:30", 10, 0, 0); // 10 min parado, sem andar
  const andando = trip("11:40", 30, 0.0009).map((p) => ({ ...p, latitude: p.latitude }));
  const trips = lunchTrips([...parado, ...andando], DAY);
  expect(trips).toHaveLength(1);
  expect(trips[0][0].speed).toBeGreaterThanOrEqual(5);
});

test("sem pontos não há trechos nem quilômetros", () => {
  expect(lunchTrips([], DAY)).toEqual([]);
  expect(lunchKm([])).toBe(0);
});

test("compactLunchTrips: só [lat, lon] com 5 casas, sem pontos colados e com as pontas", () => {
  const dense = trip("12:00", 30, 0.00002); // pontos a ~2 m um do outro, ~58 m no total
  const [compact] = compactLunchTrips([dense]);
  expect(compact.length).toBeLessThan(dense.length / 4);
  expect(compact[0]).toEqual([Number(dense[0].latitude.toFixed(5)), Number(dense[0].longitude.toFixed(5))]);
  const last = dense[dense.length - 1];
  expect(compact[compact.length - 1]).toEqual([Number(last.latitude.toFixed(5)), Number(last.longitude.toFixed(5))]);
  expect(compact.every(([lat, lon]) => Number(lat.toFixed(5)) === lat && Number(lon.toFixed(5)) === lon)).toBe(true);
});

test("compactLunchTrips preserva a distância do trecho (±2%)", () => {
  const original = lunchTrips(trip("12:00", 30, 0.0009), DAY);
  const asCoords = compactLunchTrips(original).map((path) =>
    path.map(([latitude, longitude]) => ({ latitude, longitude, timestamp: 0, speed: 30 }))
  );
  expect(lunchKm(asCoords)).toBeGreaterThanOrEqual(lunchKm(original) * 0.98);
});
