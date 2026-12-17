import type { StopPoint } from "../src/types";
import { distanceMeters } from "../src/map/fuel";
import { parseDateTime } from "./import-shared";

/**
 * O rastreador costuma ficar calado à noite. Se o primeiro sinal do dia já é num lugar diferente
 * de onde o carro estava na noite anterior, ele não dormiu ali: chegou de manhã para trabalhar.
 */

type Known = { latitude: number; longitude: number; timestamp: number };
type SegmentLike = {
  startTime: string;
  endTime: string;
  start: { latitude: number; longitude: number } | null;
  end: { latitude: number; longitude: number } | null;
};

const HOUR = 3600_000;
/** Até essa distância do último sinal da noite, é o mesmo lugar. */
const SAME_PLACE_M = 400;
/** Antes disso, uma parada de manhã ainda é o pernoite de quem acordou o rastreador cedo. */
const EARLIEST_ARRIVAL_HOUR = 4;
const LATEST_ARRIVAL_HOUR = 12;
/** Sinal mais velho que isso não diz onde o carro dormiu. */
const MAX_SIGNAL_AGE_H = 36;

const startOf = (day: string) => Date.parse(`${day}T00:00:00-03:00`);

/** Última posição conhecida do veículo antes do dia começar. */
export function lastKnownBefore(segments: SegmentLike[], day: string): Known | null {
  const limit = startOf(day);
  let best: Known | null = null;
  for (const segment of segments) {
    const place = segment.end ?? segment.start;
    const timestamp = parseDateTime(segment.endTime || segment.startTime);
    if (!place || !Number.isFinite(timestamp) || timestamp >= limit) continue;
    if (!best || timestamp > best.timestamp) best = { latitude: place.latitude, longitude: place.longitude, timestamp };
  }
  return best;
}

export function markMorningArrival(stops: StopPoint[], day: string, previous: Known | null): StopPoint[] {
  const dayStart = startOf(day);
  if (!previous || dayStart - previous.timestamp > MAX_SIGNAL_AGE_H * HOUR) return stops;
  // O primeiro sinal do dia: o início, ou a primeira parada quando o início veio colado nela.
  const first = stops
    .filter((stop) => stop.kind === "start" || (stop.kind === "stop" && !stop.anchor && stop.durationMinutes > 0))
    .sort((a, b) => a.timestamp - b.timestamp)[0];
  if (!first || first.timestamp < dayStart + EARLIEST_ARRIVAL_HOUR * HOUR || first.timestamp > dayStart + LATEST_ARRIVAL_HOUR * HOUR) return stops;
  if (distanceMeters(previous.latitude, previous.longitude, first.latitude, first.longitude) <= SAME_PLACE_M) return stops;
  return stops.map((stop) => (stop === first ? { ...stop, sleptElsewhere: true } : stop));
}
