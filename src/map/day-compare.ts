import type { Coordinate, Hotel, StopPoint } from "../types";
import { nearestBase } from "./bases";
import { distanceMeters } from "./fuel";
import { insightOfDay, type DayInsight } from "./day-insights";
import { nearestHotel } from "./hotels";
import type { Workday } from "./workday";

/**
 * Compara os dias de uma mesma equipe: onde ela trabalhou, onde dormiu e quanto andou entre o
 * lugar de dormir e a área de serviço. Serve para ver quem volta à base e retorna ao mesmo lugar
 * todo dia, quando um hotel perto da área custaria menos.
 */
export interface DayTrace {
  day: string;
  route: Coordinate[];
  /** Paradas já com posto, hotel, base e jornada marcados. */
  stops: StopPoint[];
  workday: Workday | null;
  distanceKm: number;
}

export type SleepKind = "base" | "hotel" | "other";
export interface Place {
  latitude: number;
  longitude: number;
}

export interface DaySummary {
  day: string;
  km: number;
  workday: Workday | null;
  wake: Place | null;
  bed: Place | null;
  wakeLabel: string;
  bedLabel: string;
  bedKind: SleepKind | null;
  workStops: StopPoint[];
  workMinutes: number;
  center: Place | null;
  /** Km do lugar onde acordou até a primeira parada de trabalho. */
  outKm: number | null;
  /** Km da última parada de trabalho até o lugar onde foi dormir. */
  backKm: number | null;
  /** Tempo andando, paradas por tipo e hora extra estimada. */
  insight: DayInsight;
}

export interface PairSummary {
  from: string;
  to: string;
  /** Os dois dias são seguidos no calendário. */
  consecutive: boolean;
  verdict: "repeated" | "changed" | "unknown";
  /** Parte do tempo de trabalho do segundo dia feita perto de onde se trabalhou no primeiro. */
  sharedShare: number | null;
  centerKm: number | null;
  slept: SleepKind | null;
  /** Onde dormiu entre os dois dias, e o centro do trabalho do segundo. */
  bed: (Place & { label: string }) | null;
  area: Place | null;
  /** Km entre a área e o lugar de dormir, sem os desvios: a volta do primeiro dia mais a ida do segundo. */
  shuttleKm: number | null;
  hotelNear: { name: string; km: number } | null;
}

/** Trabalho a até essa distância de uma parada do dia anterior é "a mesma região". */
const SHARED_M = 2_000;
const SAME_CENTER_KM = 3;
const SHARED_MIN = 0.5;
const HOTEL_NEAR_MAX_KM = 15;
const WORK_MIN = 15;
const DAY_MS = 86_400_000;

/** Parada de serviço em campo. */
export const isWork = (stop: StopPoint) =>
  stop.kind === "stop" &&
  !stop.anchor &&
  !stop.rest &&
  !stop.meal &&
  !stop.support &&
  !stop.baseName &&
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

function sleepPlace(place: Place | null, hotels: Hotel[]): { kind: SleepKind | null; label: string } {
  if (!place) return { kind: null, label: "—" };
  const base = nearestBase(place.latitude, place.longitude);
  if (base) return { kind: "base", label: `Base ${base.name}` };
  const near = nearestHotel(place.latitude, place.longitude, hotels, 700);
  if (near) return { kind: "hotel", label: /^hotel/i.test(near.hotel.name) ? near.hotel.name : `Hotel ${near.hotel.name}` };
  return { kind: "other", label: "Outro local" };
}

function summarize(trace: DayTrace, hotels: Hotel[]): DaySummary {
  const { route, workday } = trace;
  const workStops = trace.stops.filter(isWork).sort((a, b) => a.timestamp - b.timestamp);
  const workMinutes = workStops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
  const center =
    workMinutes > 0
      ? {
          latitude: workStops.reduce((sum, stop) => sum + stop.latitude * stop.durationMinutes, 0) / workMinutes,
          longitude: workStops.reduce((sum, stop) => sum + stop.longitude * stop.durationMinutes, 0) / workMinutes
        }
      : null;

  const dayEnd = workday?.end ?? route[route.length - 1]?.timestamp ?? null;
  const wake = workday ? placeAt(route, workday.start) : null;
  const bed = dayEnd !== null ? placeAt(route, dayEnd) : null;
  const first = workStops[0];
  const last = workStops[workStops.length - 1];
  const outKm = workday && first ? pathKm(route, workday.start, first.timestamp) : null;
  const backKm =
    dayEnd !== null && last ? pathKm(route, last.timestamp + (last.stayMinutes ?? last.durationMinutes) * 60_000, dayEnd) : null;

  return {
    day: trace.day,
    km: trace.distanceKm,
    workday,
    wake,
    bed,
    wakeLabel: sleepPlace(wake, hotels).label,
    bedLabel: sleepPlace(bed, hotels).label,
    bedKind: sleepPlace(bed, hotels).kind,
    workStops,
    workMinutes,
    center,
    outKm,
    backKm,
    insight: insightOfDay(trace)
  };
}

function pair(a: DaySummary, b: DaySummary, hotels: Hotel[]): PairSummary {
  const consecutive =
    Date.parse(`${b.day}T12:00:00-03:00`) - Date.parse(`${a.day}T12:00:00-03:00`) === DAY_MS;
  const comparable = a.center !== null && b.center !== null && b.workMinutes > 0;

  let sharedShare: number | null = null;
  let centerKm: number | null = null;
  if (comparable) {
    const shared = b.workStops
      .filter((stop) => a.workStops.some((other) => distanceMeters(stop.latitude, stop.longitude, other.latitude, other.longitude) <= SHARED_M))
      .reduce((sum, stop) => sum + stop.durationMinutes, 0);
    sharedShare = shared / b.workMinutes;
    centerKm = distanceMeters(a.center!.latitude, a.center!.longitude, b.center!.latitude, b.center!.longitude) / 1000;
  }
  const verdict = !comparable ? "unknown" : sharedShare! >= SHARED_MIN || centerKm! <= SAME_CENTER_KM ? "repeated" : "changed";

  let hotelNear: PairSummary["hotelNear"] = null;
  if (b.center) {
    for (const hotel of hotels) {
      const km = distanceMeters(b.center.latitude, b.center.longitude, hotel.latitude, hotel.longitude) / 1000;
      if (km <= HOTEL_NEAR_MAX_KM && (!hotelNear || km < hotelNear.km)) hotelNear = { name: hotel.name, km };
    }
  }

  return {
    from: a.day,
    to: b.day,
    consecutive,
    verdict,
    sharedShare,
    centerKm,
    slept: a.bedKind,
    bed: a.bed && { ...a.bed, label: a.bedLabel },
    area: b.center,
    shuttleKm:
      a.backKm !== null && b.outKm !== null
        ? commuteKm(a.backKm, a.workStops[a.workStops.length - 1], a.bed) + commuteKm(b.outKm, b.wake, b.workStops[0])
        : null,
    hotelNear
  };
}

export function compareDays(traces: DayTrace[], hotels: Hotel[]): { days: DaySummary[]; pairs: PairSummary[] } {
  const days = [...traces].sort((a, b) => a.day.localeCompare(b.day)).map((trace) => summarize(trace, hotels));
  const pairs = days.slice(1).map((day, index) => pair(days[index], day, hotels));
  return { days, pairs };
}
