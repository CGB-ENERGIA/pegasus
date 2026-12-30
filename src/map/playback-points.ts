import type { Coordinate, StopPoint } from "../types";
import { distanceMeters } from "./fuel";
import { SAME_STOP_M, STOPPED_KMH, type TimelineEntry } from "./last-signal";
import { progressAtStop, progressAtTimestamp, readableRoute } from "./playback";

/** Os momentos do dia para pular durante a reprodução. */

export interface PlaybackPoint {
  key: string;
  title: string;
  timestamp: number;
  /** Onde fica na barra, de 0 a 1. */
  at: number;
  /** Quanto durou a parada, quando é uma. */
  minutes: number;
}

/** Pausou no meio: continua dali. Nunca tocou, ou chegou ao fim: começa de novo. */
export const resumeFrom = (replaying: boolean, progress: number) => (replaying && progress > 0 && progress < 1 ? progress : 0);

function placeOf(point: StopPoint, number: number | null) {
  if (point.workshop) return point.workshop.base ? `Oficina · ${point.workshop.base}` : "Oficina";
  if (point.baseName) return point.baseName;
  if (point.place) return `${point.meal ? "Almoço" : "Descanso"} · ${point.place}`;
  if (point.isFuelStop) return `Posto${point.fuelStationName ? ` · ${point.fuelStationName}` : ""}`;
  if (point.isHotelStop) return `Hotel${point.hotelName ? ` · ${point.hotelName}` : ""}`;
  return number === null ? "Parada" : `Ponto ${number}`;
}

export function playbackPoints(entries: readonly TimelineEntry[], route: readonly Coordinate[]): PlaybackPoint[] {
  const shown = readableRoute([...route]);
  if (shown.length < 2) return [];
  const spot = (key: string, title: string, timestamp: number, minutes = 0, stop?: StopPoint): PlaybackPoint => ({
    key,
    title,
    timestamp,
    minutes,
    // O mesmo lugar da barra para onde leva o clique no mapa.
    at: stop ? progressAtStop(shown, stop) : progressAtTimestamp(shown, timestamp)
  });
  /** O percurso guardado termina antes do último sinal: se o carro não saiu do lugar, a parada vai até ele. */
  const minutesOf = (point: StopPoint, next: TimelineEntry | undefined) =>
    next?.kind === "signal" && next.signal.speed < STOPPED_KMH && distanceMeters(point.latitude, point.longitude, next.signal.latitude, next.signal.longitude) <= SAME_STOP_M
      ? Math.max(point.durationMinutes, Math.round((next.signal.timestamp - point.timestamp) / 60_000))
      : point.durationMinutes;
  return entries.flatMap((entry, index) => {
    if (entry.kind === "signal") return [spot("signal", "Última posição", entry.signal.timestamp)];
    if (entry.kind !== "event") return [];
    const { point, role, number } = entry.item;
    const key = `${role}-${point.timestamp}-${point.index}`;
    if (role === "start") return [spot(key, "Início", point.timestamp)];
    if (role === "end") return [spot(key, "Fim", point.timestamp)];
    const parked = role === "stop" || (role === "other" && !point.anchor && point.durationMinutes > 0);
    return parked ? [spot(key, placeOf(point, number), point.timestamp, minutesOf(point, entries[index + 1]), point)] : [];
  });
}

/** O último ponto que a reprodução já alcançou. */
export function currentPoint(points: ReadonlyArray<{ at: number }>, progress: number) {
  let current = -1;
  points.forEach((point, index) => {
    if (point.at <= progress + 1e-6) current = index;
  });
  return current;
}
