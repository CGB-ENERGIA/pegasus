import { expect, test } from "bun:test";
import type { FuelStation } from "../types";
import { distanceMeters, nearestFuelStation } from "./fuel";

const station = (id: string, latitude: number, longitude: number): FuelStation => ({ id, name: id, brand: null, latitude, longitude });
/** A busca de antes: um por um, na ordem da lista. */
function oneByOne(latitude: number, longitude: number, stations: FuelStation[], radius: number) {
  let best: { station: FuelStation; distance: number } | null = null;
  for (const item of stations) {
    const distance = distanceMeters(latitude, longitude, item.latitude, item.longitude);
    if (distance <= radius && (!best || distance < best.distance)) best = { station: item, distance };
  }
  return best;
}
/** Sorteio repetível. */
function random(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}

test("procurar só por perto acha o mesmo posto que olhar a lista inteira", () => {
  const next = random(7);
  // Cidade cheia, atravessando os dois hemisférios e o meridiano de Greenwich, onde a conta da região pode errar.
  for (const [lat, lon] of [[-4.2, -44.8], [0, -44.8], [-23.5, 0], [59.9, 10.7]]) {
    const near = () => [lat + (next() - 0.5) * 0.06, lon + (next() - 0.5) * 0.06] as const;
    const stations = Array.from({ length: 400 }, (_, index) => station(String(index), ...near()));
    for (const radius of [120, 700, 2500]) {
      for (let index = 0; index < 150; index += 1) {
        const [a, o] = near();
        expect(nearestFuelStation(a, o, stations, radius)).toEqual(oneByOne(a, o, stations, radius));
      }
    }
  }
});

test("dois postos no mesmo ponto: vale o primeiro da lista, como antes", () => {
  const stations = [station("longe", -4.3, -44.8), station("primeiro", -4.2, -44.8), station("segundo", -4.2, -44.8)];
  expect(nearestFuelStation(-4.2001, -44.8, stations)?.station.id).toBe("primeiro");
});

test("lista vazia, posto sem coordenada e parada sem coordenada não acham nada", () => {
  expect(nearestFuelStation(-4.2, -44.8, [])).toBeNull();
  expect(nearestFuelStation(-4.2, -44.8, [station("sem", NaN, NaN)])).toBeNull();
  expect(nearestFuelStation(NaN, NaN, [station("a", -4.2, -44.8)])).toBeNull();
});

test("com milhares de postos, dezenas de milhares de paradas não travam a conta", () => {
  const next = random(3);
  const stations = Array.from({ length: 11_000 }, (_, index) => station(String(index), -23 + next() * 21, -48 + next() * 8));
  const start = performance.now();
  for (let index = 0; index < 30_000; index += 1) nearestFuelStation(-23 + next() * 21, -48 + next() * 8, stations);
  // Um por um passava de 10 s; a folga é para computador ocupado.
  expect(performance.now() - start).toBeLessThan(2_000);
});
