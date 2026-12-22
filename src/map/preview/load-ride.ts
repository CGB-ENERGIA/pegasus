import type { Coordinate } from "../../types";
import { distanceMeters } from "../fuel";
import { hasPosition } from "../position";
import { plausibleMeters } from "../travel";
import { loadStreets, tilesAlong } from "./open-tiles";
import { buildRide, type Ride } from "./ride";
import { buildRoadGraph, matchRoute, type TimedPlace } from "./road-graph";

/** Percurso muito longo: além disto, o que sobrar fica em linha reta. */
const MAX_TILES = 220;

/** Marca como buraco o trecho que o carro não teria como ter feito: ali não se inventa caminho. */
export function markGaps(route: readonly Coordinate[]): TimedPlace[] {
  return route.filter(hasPosition).map((point, index, all) => {
    const before = all[index - 1];
    const far = before ? distanceMeters(before.latitude, before.longitude, point.latitude, point.longitude) : 0;
    const gapBefore = Boolean(before && (point.gapBefore || (far > 0 && plausibleMeters(before, point) === 0)));
    return { longitude: point.longitude, latitude: point.latitude, timestamp: point.timestamp, ...(gapBefore ? { gapBefore } : {}) };
  });
}

/** O passeio da rota pelas ruas. Sem o mapa de ruas, vale o traçado do GPS. */
export async function loadRide(route: readonly Coordinate[]): Promise<Ride | null> {
  const places = markGaps(route);
  if (places.length < 2) return null;
  const answers = await Promise.allSettled(tilesAlong(places).slice(0, MAX_TILES).map(loadStreets));
  const streets = answers.flatMap((answer) => (answer.status === "fulfilled" ? answer.value : []));
  return buildRide(streets.length ? matchRoute(places, buildRoadGraph(streets, places[0])) : places);
}
