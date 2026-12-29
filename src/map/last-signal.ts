import type { Coordinate, StopPoint, Vehicle } from "../types";
import { distanceMeters } from "./fuel";
import { plausibleMeters } from "./travel";
import type { TimelineItem } from "./history-timeline";
import type { Workday } from "./workday";

/** Última notícia de um veículo com a jornada ainda aberta. */
export interface LastSignal {
  latitude: number;
  longitude: number;
  timestamp: number;
  speed: number;
  /** O rastreador parou de enviar: o que veio depois não se sabe. */
  silent: boolean;
}

export function lastSignal(input: {
  vehicle: Pick<Vehicle, "status" | "latitude" | "longitude" | "lastUpdate" | "speed">;
  route: Coordinate[];
  workday: Workday | null;
}): LastSignal | null {
  const { vehicle, route, workday } = input;
  if (!workday || workday.end !== null) return null;
  const tail = route[route.length - 1];
  const newest = tail && tail.timestamp > vehicle.lastUpdate ? tail : { ...vehicle, timestamp: vehicle.lastUpdate };
  if (!(newest.timestamp > 0)) return null;
  return {
    latitude: newest.latitude,
    longitude: newest.longitude,
    timestamp: newest.timestamp,
    speed: newest.speed || 0,
    silent: vehicle.status === "offline"
  };
}

/** Divide o tempo fora de paradas entre o que foi rodado e o que ficou sem sinal, que não se sabe o que foi. */
export function splitSilence(minutes: number, signal: LastSignal | null, now: number) {
  const mute = signal?.silent ? Math.max(0, Math.round((now - signal.timestamp) / 60_000)) : 0;
  const silent = Math.min(mute, Math.max(0, minutes));
  return { moving: Math.max(0, minutes - silent), silent };
}

/** Até aqui, e sem velocidade, a última posição ainda é a da parada. */
export const SAME_STOP_M = 300;
export const STOPPED_KMH = 5;

/**
 * O percurso guardado termina antes do último sinal. Se o carro não saiu do lugar, a última parada vai até ele: é o
 * mesmo tempo que o histórico mostra. Só para exibir; as contas do dia usam as paradas como vieram.
 */
export function untilSignal(stops: StopPoint[], signal: LastSignal | null, route: readonly Coordinate[]): StopPoint[] {
  if (!signal || signal.speed >= STOPPED_KMH) return stops;
  const last = stops.reduce<StopPoint | null>((best, stop) => (stop.kind === "stop" && !stop.anchor && stop.durationMinutes > 0 && (!best || stop.timestamp > best.timestamp) ? stop : best), null);
  if (!last || last.rest || last.meal) return stops;
  const near = (place: { latitude: number; longitude: number }) => distanceMeters(last.latitude, last.longitude, place.latitude, place.longitude) <= SAME_STOP_M;
  const minutes = Math.round((signal.timestamp - last.timestamp) / 60_000);
  if (minutes <= last.durationMinutes || !near(signal) || route.some((point) => point.timestamp > last.timestamp && !near(point))) return stops;
  return stops.map((stop) => (stop === last ? { ...stop, durationMinutes: minutes } : stop));
}

/** Com a jornada aberta, o fim do trajeto é só o último lugar onde o veículo foi visto. */
export const markLastSignal = (stops: StopPoint[], workday: Workday | null): StopPoint[] =>
  workday && workday.end === null ? stops.map((stop) => (stop.kind === "end" ? { ...stop, lastSignal: true } : stop)) : stops;

export type TimelineEntry =
  | { kind: "event"; item: TimelineItem }
  /** Deslocamento entre dois eventos. `onlyLeg`: o dia inteiro foi um trajeto só. */
  | { kind: "leg"; from: number; to: number; km: number; onlyLeg: boolean }
  | { kind: "signal"; signal: LastSignal };

const MIN = 60_000;
/** Menos que isto é manobra. */
const LEG_MIN_KM = 0.3;
/** Folga entre a saída de uma parada e o último sinal para considerar que o veículo segue nela. */
const STILL_THERE = 5 * MIN;

const leftAt = (point: StopPoint) =>
  point.kind === "stop" ? point.timestamp + (point.stayMinutes ?? point.durationMinutes) * MIN : point.timestamp;

function travelled(route: Coordinate[], from: number, to: number) {
  let meters = 0;
  for (let i = 1; i < route.length; i += 1) {
    const [a, b] = [route[i - 1], route[i]];
    if (a.timestamp < from || b.timestamp > to || b.gapBefore) continue;
    meters += plausibleMeters(a, b);
  }
  return meters / 1000;
}

/** O histórico como se lê: os eventos, o que foi rodado entre eles e, com a jornada aberta, a última notícia. */
export function timelineEntries(items: TimelineItem[], route: Coordinate[], signal: LastSignal | null): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  let previous: StopPoint | null = null;
  const travel = (to: number) => {
    if (!previous) return;
    const from = leftAt(previous);
    const km = travelled(route, from, to);
    if (to > from && km >= LEG_MIN_KM) entries.push({ kind: "leg", from, to, km, onlyLeg: false });
  };
  for (const item of items) {
    const milestone = item.role === "start" || item.role === "stop" || item.role === "end" || (item.role === "other" && !item.point.anchor);
    if (milestone) travel(item.point.timestamp);
    entries.push({ kind: "event", item });
    if (item.role === "end") previous = null;
    else if (milestone) previous = item.point;
  }
  if (signal) {
    const last = previous as StopPoint | null;
    const stillThere = last?.kind === "stop" && signal.timestamp <= leftAt(last) + STILL_THERE;
    if (!stillThere) travel(signal.timestamp);
    if (!stillThere || signal.silent) entries.push({ kind: "signal", signal });
  }
  const legs = entries.filter((entry) => entry.kind === "leg");
  const stopped = items.some((item) => item.role === "stop" || (item.role === "other" && item.point.durationMinutes > 0));
  if (legs.length === 1 && !stopped) return entries.map((entry) => (entry.kind === "leg" ? { ...entry, onlyLeg: true } : entry));
  return entries;
}
