import type { PlannedWork, StopPoint } from "../types";
import { distanceMeters } from "./fuel";
import { workReachMeters } from "./plan-areas";

type Located = PlannedWork & { latitude: number; longitude: number };

const located = (work: PlannedWork): work is Located =>
  !work.suspect &&
  work.latitude !== null &&
  work.longitude !== null &&
  Number.isFinite(work.latitude) &&
  Number.isFinite(work.longitude) &&
  !(work.latitude === 0 && work.longitude === 0);

/**
 * Diz, para cada parada de trabalho, se ela foi na região de uma obra programada no SGPO (o mesmo
 * raio desenhado no mapa). Só afirma "fora" quando todas as obras do dia têm local confiável: a
 * parada pode ser justamente na obra sem coordenada.
 */
export function annotateStopsWithPlan(stops: StopPoint[], works: PlannedWork[] | null): StopPoint[] {
  const known = (works ?? []).filter(located);
  if (!known.length) return stops;
  const complete = known.length === works!.length;

  return stops.map((stop) => {
    if (stop.kind !== "stop" || stop.anchor || !(stop.durationMinutes > 0)) return stop;
    if (stop.rest || stop.meal || stop.support || stop.baseName || stop.isFuelStop || stop.isHotelStop) return stop;
    let inside = false;
    let nearest = Infinity;
    for (const work of known) {
      const distance = distanceMeters(work.latitude, work.longitude, stop.latitude, stop.longitude);
      nearest = Math.min(nearest, distance);
      if (distance <= workReachMeters(work, work.latitude, work.longitude)) inside = true;
    }
    if (!inside && !complete) return stop;
    return { ...stop, plan: { inside, distanceM: Math.round(nearest) } };
  });
}
