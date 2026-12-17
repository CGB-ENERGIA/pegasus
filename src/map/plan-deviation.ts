import type { Coordinate, PlannedWork } from "../types";
import { distanceMeters } from "./fuel";

/** Distância, em metros, do ponto ao trecho mais próximo do trajeto (segmentos entre pontos consecutivos). */
export function distanceToRouteMeters(route: Coordinate[], latitude: number, longitude: number): number | null {
  if (!route.length) return null;
  if (route.length === 1) return distanceMeters(route[0].latitude, route[0].longitude, latitude, longitude);
  // Escala local: 1° de latitude ≈ 111 km; 1° de longitude ≈ 111 km × cos(lat). Suficiente para trechos curtos.
  const kx = 111_320 * Math.cos((latitude * Math.PI) / 180);
  const ky = 110_574;
  let best = Infinity;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    const ax = (a.longitude - longitude) * kx;
    const ay = (a.latitude - latitude) * ky;
    const bx = (b.longitude - longitude) * kx;
    const by = (b.latitude - latitude) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const px = ax + t * dx;
    const py = ay + t * dy;
    best = Math.min(best, Math.hypot(px, py));
  }
  return best;
}

export interface PlanDeviation {
  /** Programações com coordenada e trajeto disponível. */
  checked: number;
  /** Programações a mais de `thresholdMeters` do trajeto. */
  far: number;
  /** Maior distância de uma programação até o trajeto; null se não mediu nada. */
  maxMeters: number | null;
}

/** Quanto do trajeto do dia passou perto de cada local programado. */
export function planDeviation(route: Coordinate[], works: PlannedWork[], thresholdMeters = 2000): PlanDeviation {
  let checked = 0;
  let far = 0;
  let maxMeters: number | null = null;
  for (const work of works) {
    if (work.suspect || work.latitude === null || work.longitude === null) continue;
    const d = distanceToRouteMeters(route, work.latitude, work.longitude);
    if (d === null) continue;
    checked += 1;
    if (d > thresholdMeters) far += 1;
    maxMeters = maxMeters === null ? d : Math.max(maxMeters, d);
  }
  return { checked, far, maxMeters };
}
