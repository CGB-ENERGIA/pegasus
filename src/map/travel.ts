import { distanceMeters } from "./fuel";

/** Quanto um veículo rodou: que trechos do GPS contam e quando o hodômetro da TrackCEO merece confiança. */

interface TimedPoint {
  latitude: number;
  longitude: number;
  timestamp: number;
}

/** Acima disto entre dois sinais, foi o GPS que saltou, não o veículo. */
const MAX_KMH = 150;
/** Até aqui é oscilação normal do GPS; o arredondamento do relógio não deixa medir a velocidade. */
const JITTER_M = 200;

/**
 * Metros entre dois sinais seguidos, ou 0 se a velocidade seria impossível. Trecho longo sem sinal conta:
 * o veículo esteve nos dois lugares, e a linha reta é o mínimo que ele rodou.
 */
export function plausibleMeters(from: TimedPoint, to: TimedPoint) {
  const meters = distanceMeters(from.latitude, from.longitude, to.latitude, to.longitude);
  if (meters <= JITTER_M) return meters;
  const hours = (to.timestamp - from.timestamp) / 3_600_000;
  return hours > 0 && meters / 1000 / hours <= MAX_KMH ? meters : 0;
}

export function routeKm(route: readonly TimedPoint[]) {
  let meters = 0;
  for (let index = 1; index < route.length; index += 1) meters += plausibleMeters(route[index - 1], route[index]);
  return meters / 1000;
}

/** Hodômetro parado em zero com menos que isto no GPS: é o veículo parado com o sinal oscilando. */
const MOVED_KM = 1;
/** Quanto o hodômetro pode ficar abaixo do GPS sem ser falha. */
const TOLERANCE_KM = 5;
const TOLERANCE_SHARE = 0.1;

/**
 * O km do veículo. O hodômetro da TrackCEO vale, menos quando vem zerado ou bem abaixo do que o GPS provou.
 * Quando ele é maior, fica: o GPS pode ter perdido sinal no caminho.
 */
export function chooseKm(odometer: number | null | undefined, gps: number | null | undefined): { km: number; byGps: boolean } {
  const reported = odometer && odometer > 0 ? odometer : 0;
  const measured = gps && gps > 0 ? gps : 0;
  const failed =
    reported <= 0.1 ? measured >= MOVED_KM : measured - reported > Math.max(TOLERANCE_KM, measured * TOLERANCE_SHARE);
  return failed ? { km: measured, byGps: true } : { km: reported, byGps: false };
}
