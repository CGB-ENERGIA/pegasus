import type { Coordinate, StopPoint, WorkshopOrder } from "../types";
import { distanceMeters } from "./fuel";
import type { Workday } from "./workday";

/** Um dia de uma equipe, e as medidas que a comparação de dias e a prova de retorno usam em comum. */
export interface DayTrace {
  day: string;
  route: Coordinate[];
  /** Paradas já com posto, hotel, base e jornada marcados. */
  stops: StopPoint[];
  workday: Workday | null;
  distanceKm: number;
  /** As OS da oficina que tocam o dia. */
  workshop?: WorkshopOrder[];
}

export interface Place {
  latitude: number;
  longitude: number;
}

const WORK_MIN = 15;

/** Parada de serviço em campo. */
export const isWork = (stop: StopPoint) =>
  stop.kind === "stop" &&
  !stop.anchor &&
  !stop.rest &&
  !stop.meal &&
  !stop.support &&
  !stop.baseName &&
  !stop.workshop &&
  !stop.isFuelStop &&
  !stop.isHotelStop &&
  stop.durationMinutes >= WORK_MIN;

export function placeAt(route: Coordinate[], timestamp: number): Place | null {
  let best: Coordinate | null = null;
  for (const point of route) {
    if (!best || Math.abs(point.timestamp - timestamp) < Math.abs(best.timestamp - timestamp)) best = point;
  }
  return best ? { latitude: best.latitude, longitude: best.longitude } : null;
}

/** Km percorridos entre dois instantes, somando os trechos do trajeto (salto de GPS não conta). */
export function pathKm(route: Coordinate[], from: number, to: number): number {
  let meters = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    if (b.gapBefore || a.timestamp < from || b.timestamp > to) continue;
    meters += distanceMeters(a.latitude, a.longitude, b.latitude, b.longitude);
  }
  return meters / 1000;
}

/** Quanto a estrada passa da linha reta: 1,3 vez na mediana dos trechos da frota, e até 1,8 em 85% deles. */
const ROAD_FACTOR = 1.8;
const ROAD_SLACK_KM = 3;

/**
 * Km de um trecho entre dormir e trabalhar. O que passa do caminho razoável é desvio (ir à base, buscar material), que um
 * hotel perto da área não evitaria. Com falha de sinal, vale ao menos a linha reta: a equipe esteve nas duas pontas.
 */
export function commuteKm(driven: number, from: Place | null | undefined, to: Place | null | undefined): number {
  if (!from || !to) return driven;
  const straight = distanceMeters(from.latitude, from.longitude, to.latitude, to.longitude) / 1000;
  return Math.max(straight, Math.min(driven, straight * ROAD_FACTOR + ROAD_SLACK_KM));
}
