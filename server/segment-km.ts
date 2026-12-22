import { distanceMeters } from "../src/map/fuel";
import { plausibleMeters } from "../src/map/travel";
import type { HistorySegment } from "./history";

/** Km de um trecho do histórico, sem os saltos impossíveis que ficaram no caminho guardado. */
export function segmentKm(segment: Pick<HistorySegment, "distanceKm" | "path">) {
  const path = segment.path ?? [];
  let impossible = 0;
  for (let index = 1; index < path.length; index += 1) {
    const [from, to] = [path[index - 1], path[index]].map(([latitude, longitude, seconds]) => ({
      latitude,
      longitude,
      timestamp: seconds * 1000
    }));
    if (plausibleMeters(from, to) === 0) impossible += distanceMeters(from.latitude, from.longitude, to.latitude, to.longitude) / 1000;
  }
  return impossible ? Math.max(0, segment.distanceKm - impossible) : segment.distanceKm;
}
