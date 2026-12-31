import { distanceMeters } from "../src/map/fuel";
import type { FuelRefill } from "./fuel-refills";
import { fuelRefillsStamp, loadFuelRefills } from "./fuel-refills";
import { carsAround } from "./route-report";

/**
 * Onde fica cada posto, aprendido dos próprios abastecimentos: é o lugar em que os carros estavam parados quando o
 * cartão passou. O mapa público só conhece metade dos postos que a frota usa. Com isso dá para saber que o carro esteve no
 * posto mesmo quando abasteceu rápido demais para virar parada. O contrário não se afirma: com o rastreador mudo, o
 * histórico repete o último lugar, e o carro parece longe sem estar.
 */
interface Place {
  latitude: number;
  longitude: number;
}
export interface CarPoint extends Place {
  still: boolean;
}
/** Por onde o carro passou em volta de um horário. */
export type Around = (plate: string, at: number, windowMs: number) => CarPoint[];

const MIN = 60_000;
/** Para aprender, o carro parado bem na hora; para conferir, uma folga para o relógio do posto. */
const LEARN_MS = 3 * MIN;
const CHECK_MS = 6 * MIN;
const SAME_STATION_M = 200;
/** O ponto é aprendido dos carros, e o pátio é grande. */
const AT_STATION_M = 300;
const LEAST_REFILLS = 3;
const LEAST_CARS = 2;
/** O mesmo código com carros espalhados não diz onde o posto fica. */
const LEAST_SHARE = 0.6;
const SAMPLE = 200;

const keyOf = (refill: FuelRefill) => refill.stationCode ?? refill.stationName;
const meters = (a: Place, b: Place) => distanceMeters(a.latitude, a.longitude, b.latitude, b.longitude);
const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];

export function learnStations(refills: readonly FuelRefill[], around: Around): Map<string, Place> {
  const seen = new Map<string, Array<Place & { plate: string }>>();
  for (const refill of refills) {
    const point = around(refill.plate, refill.timestamp, LEARN_MS).find((item) => item.still);
    if (!point) continue;
    const list = seen.get(keyOf(refill)) ?? [];
    list.push({ latitude: point.latitude, longitude: point.longitude, plate: refill.plate });
    seen.set(keyOf(refill), list);
  }
  const stations = new Map<string, Place>();
  for (const [key, all] of seen) {
    const points = all.slice(-SAMPLE);
    let group: typeof points = [];
    for (const point of points) {
      const near = points.filter((other) => meters(point, other) <= SAME_STATION_M);
      if (near.length > group.length) group = near;
    }
    if (group.length < LEAST_REFILLS || group.length < points.length * LEAST_SHARE || new Set(group.map(({ plate }) => plate)).size < LEAST_CARS) continue;
    stations.set(key, { latitude: median(group.map(({ latitude }) => latitude)), longitude: median(group.map(({ longitude }) => longitude)) });
  }
  return stations;
}

/** Marca os abastecimentos em que o carro passou pelo posto na hora do cartão. */
export function markAtStation(refills: readonly FuelRefill[], stations: ReadonlyMap<string, Place>, around: Around): FuelRefill[] {
  return refills.map((refill) => {
    const station = stations.get(keyOf(refill));
    const there = station && around(refill.plate, refill.timestamp, CHECK_MS).some((point) => meters(point, station) <= AT_STATION_M);
    return there ? { ...refill, atStation: true } : refill;
  });
}

let learned: { around: Around; stamp: string; stations: Map<string, Place> } | null = null;

/** Os abastecimentos de dias fechados, com a marca de quem estava no posto. Se algo falhar, voltam como vieram. */
export async function locateRefills(refills: FuelRefill[]): Promise<FuelRefill[]> {
  if (!refills.length) return refills;
  try {
    const [around, stamp] = [await carsAround(), await fuelRefillsStamp()];
    if (!around) return refills;
    if (learned?.around !== around || learned.stamp !== stamp) learned = { around, stamp, stations: learnStations(await loadFuelRefills(), around) };
    return markAtStation(refills, learned.stations, around);
  } catch (error) {
    console.warn(`Postos do cartão: ${error instanceof Error ? error.message : "falha"}`);
    return refills;
  }
}
