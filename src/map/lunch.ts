import type { Coordinate } from "../types";
import { distanceMeters } from "./fuel";

export const LUNCH_START_HOUR = 11;
export const LUNCH_END_HOUR = 14;
export const LUNCH_MIN_KM = 2;
const MAX_GAP_MS = 10 * 60_000;
const MOVING_KMH = 5;

/** Trechos em movimento entre 11h e 14h (horário de Brasília) com pelo menos 2 km. */
export function lunchTrips(points: Coordinate[], day: string): Coordinate[][] {
  const start = Date.parse(`${day}T${String(LUNCH_START_HOUR).padStart(2, "0")}:00:00-03:00`);
  const end = Date.parse(`${day}T${String(LUNCH_END_HOUR).padStart(2, "0")}:00:00-03:00`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return [];

  const groups: Coordinate[][] = [];
  let current: Coordinate[] = [];
  let previous: Coordinate | null = null;
  for (const point of points) {
    if (point.timestamp < start || point.timestamp >= end) continue;
    const split =
      previous !== null && (point.gapBefore || point.timestamp - previous.timestamp > MAX_GAP_MS);
    if (split && current.length) {
      groups.push(current);
      current = [];
    }
    current.push(point);
    previous = point;
  }
  if (current.length) groups.push(current);

  return groups
    .map((group) => {
      let from = 0;
      let to = group.length - 1;
      while (from <= to && group[from].speed < MOVING_KMH) from++;
      while (to >= from && group[to].speed < MOVING_KMH) to--;
      return group.slice(from, to + 1);
    })
    .filter((group) => pathMeters(group) >= LUNCH_MIN_KM * 1000);
}

function pathMeters(points: Coordinate[]) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += distanceMeters(
      points[i - 1].latitude,
      points[i - 1].longitude,
      points[i].latitude,
      points[i].longitude
    );
  }
  return total;
}

export function lunchKm(trips: Coordinate[][]): number {
  return Number((trips.reduce((sum, trip) => sum + pathMeters(trip), 0) / 1000).toFixed(1));
}

const KEEP_EVERY_METERS = 25;

/** Caminho enxuto de um trecho: só [latitude, longitude]. */
export type LunchPath = Array<[number, number]>;

/**
 * Versão leve para enviar ao navegador: só [latitude, longitude] com 5 casas (~1 m) e sem pontos
 * a menos de 25 m do último mantido. As pontas do trecho ficam sempre.
 */
export function compactLunchTrips(trips: Coordinate[][]): LunchPath[] {
  return trips.map((trip) => {
    const kept: Coordinate[] = [];
    const path: LunchPath = [];
    trip.forEach((point, index) => {
      const last = kept[kept.length - 1];
      const isEdge = index === 0 || index === trip.length - 1;
      if (
        isEdge ||
        !last ||
        distanceMeters(last.latitude, last.longitude, point.latitude, point.longitude) >= KEEP_EVERY_METERS
      ) {
        kept.push(point);
        path.push([Number(point.latitude.toFixed(5)), Number(point.longitude.toFixed(5))]);
      }
    });
    return path;
  });
}
