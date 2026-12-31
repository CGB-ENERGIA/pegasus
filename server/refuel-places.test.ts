import { expect, test } from "bun:test";
import type { FuelRefill } from "./fuel-refills";
import { learnStations, markAtStation, type CarPoint } from "./refuel-places";

const T0 = Date.parse("2026-12-10T08:00:00-03:00");
const POSTO = { latitude: -4.2, longitude: -44.8 };
/** Uns 11 km ao norte. */
const LONGE = { latitude: -4.1, longitude: -44.8 };
const refill = (id: number, plate: string, station = "10"): FuelRefill => ({
  id: String(id), plate, timestamp: T0 + id * 3_600_000, day: "2026-12-10", liters: 30, pricePerLiter: 7, totalValue: 210, fuelType: "DIESEL", stationName: "POSTO", stationCode: station, city: null, state: null, address: null, driver: null, odometer: null
});
const still = (at: { latitude: number; longitude: number }, metersNorth = 0): CarPoint => ({ latitude: at.latitude + metersNorth / 111_000, longitude: at.longitude, still: true });
/** Onde cada carro estava no minuto de cada abastecimento. */
const around = (seen: Record<string, CarPoint[]>) => (plate: string, at: number) => seen[`${plate}${(at - T0) / 3_600_000}`] ?? [];

const FOUR = [refill(1, "AAA"), refill(2, "BBB"), refill(3, "AAA"), refill(4, "CCC")];
const AT_STATION = { AAA1: [still(POSTO)], BBB2: [still(POSTO, 40)], AAA3: [still(POSTO, -30)], CCC4: [still(POSTO, 20)] };

test("o lugar do posto é onde os carros estavam parados quando o cartão passou", () => {
  const place = learnStations(FOUR, around(AT_STATION)).get("10")!;
  expect(Math.abs(place.latitude - POSTO.latitude) * 111_000).toBeLessThan(45);
});

test("sem certeza não se aprende: poucos casos, um carro só, em movimento ou cada um num canto", () => {
  expect(learnStations(FOUR.slice(0, 2), around(AT_STATION)).size).toBe(0);
  const alone = [refill(1, "AAA"), refill(2, "AAA"), refill(3, "AAA")];
  expect(learnStations(alone, around({ AAA1: [still(POSTO)], AAA2: [still(POSTO)], AAA3: [still(POSTO)] })).size).toBe(0);
  const moving = Object.fromEntries(Object.entries(AT_STATION).map(([key, [point]]) => [key, [{ ...point, still: false }]]));
  expect(learnStations(FOUR, around(moving)).size).toBe(0);
  // O mesmo código em duas cidades: metade em cada uma não é maioria.
  const six = [...FOUR, refill(5, "DDD"), refill(6, "EEE"), refill(7, "FFF"), refill(8, "GGG")];
  expect(learnStations(six, around({ ...AT_STATION, DDD5: [still(LONGE)], EEE6: [still(LONGE)], FFF7: [still(LONGE)], GGG8: [still(LONGE)] })).size).toBe(0);
});

test("marca quem estava no posto na hora do cartão, parado ou só de passagem, e não afirma nada sobre os outros", () => {
  const all = [...FOUR, refill(5, "DDD"), refill(6, "EEE"), refill(7, "FFF", "99")];
  const seen = around({ ...AT_STATION, DDD5: [still(LONGE)], FFF7: [still(POSTO)] });
  const out = markAtStation(all, learnStations(all, seen), seen);
  // Longe, sem GPS no minuto e num posto que não se conhece ficam como vieram.
  expect(out.map((item) => item.atStation)).toEqual([true, true, true, true, undefined, undefined, undefined]);
  const passing = around({ AAA1: [{ ...LONGE, still: false }, { ...POSTO, still: false }] });
  expect(markAtStation([FOUR[0]], new Map([["10", POSTO]]), passing)[0].atStation).toBe(true);
});
