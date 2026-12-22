import type { Hotel, StopPoint } from "../types";
import { baseReturn, sameSite, usualBeds, type BaseReturn } from "./base-return";
import { nearestBase } from "./bases";
import { distanceMeters } from "./fuel";
import { insightOfDay, type DayInsight } from "./day-insights";
import { isWork, pathKm, placeAt, type DayTrace, type Place } from "./day-trace";
import { nearestHotel } from "./hotels";
import type { Workday } from "./workday";

export type { DayTrace } from "./day-trace";

/**
 * Compara os dias de uma mesma equipe: onde trabalhou, onde dormiu e se voltou à base e ao mesmo local.
 * A regra é a da página Repetição de região (`base-return.ts`).
 */
export type SleepKind = "base" | "hotel" | "other";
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
  /**
   * `returned`: esteve no local, foi à base e voltou ao mesmo local no dia seguinte. `same`: mesmo local nos dois
   * dias, sem a volta à base. `changed`: outro local. `unknown`: sem trabalho para comparar.
   */
  verdict: "returned" | "same" | "changed" | "unknown";
  proof: BaseReturn | null;
  /** Tempo no local em cada dia, quando é o mesmo. */
  minutes: [number, number] | null;
  centerKm: number | null;
  slept: SleepKind | null;
  hotelNear: { name: string; km: number } | null;
}

const HOTEL_NEAR_MAX_KM = 15;
const DAY_MS = 86_400_000;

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

function pair(a: DaySummary, b: DaySummary, first: DayTrace, second: DayTrace, sleeps: readonly Place[], hotels: Hotel[]): PairSummary {
  const proof = baseReturn(first, second, sleeps);
  const same = proof ?? sameSite(first, second, sleeps);
  const centerKm = a.center && b.center ? distanceMeters(a.center.latitude, a.center.longitude, b.center.latitude, b.center.longitude) / 1000 : null;

  let hotelNear: PairSummary["hotelNear"] = null;
  const area = same?.site ?? b.center;
  if (area) {
    for (const hotel of hotels) {
      const km = distanceMeters(area.latitude, area.longitude, hotel.latitude, hotel.longitude) / 1000;
      if (km <= HOTEL_NEAR_MAX_KM && (!hotelNear || km < hotelNear.km)) hotelNear = { name: hotel.name, km };
    }
  }

  return {
    from: a.day,
    to: b.day,
    consecutive: Date.parse(b.day) - Date.parse(a.day) === DAY_MS,
    verdict: proof ? "returned" : same ? "same" : centerKm === null ? "unknown" : "changed",
    proof,
    minutes: same?.minutes ?? null,
    centerKm,
    slept: a.bedKind,
    hotelNear
  };
}

const inOrder = (traces: DayTrace[]) => [...traces].sort((a, b) => a.day.localeCompare(b.day));

export const summarizeDays = (traces: DayTrace[], hotels: Hotel[]): DaySummary[] => inOrder(traces).map((trace) => summarize(trace, hotels));

/**
 * `sleeps`: onde o veículo costuma dormir, pelo histórico; sem ele, valem só os dias comparados. `rule`: os mesmos
 * dias marcados por `ruleTrace`, para a prova sair igual à da Repetição de região.
 */
export function compareDays(traces: DayTrace[], hotels: Hotel[], sleeps?: readonly Place[], rule: DayTrace[] = traces): { days: DaySummary[]; pairs: PairSummary[] } {
  const sorted = inOrder(traces);
  const proofs = inOrder(rule);
  const days = summarizeDays(sorted, hotels);
  const beds = sleeps ?? usualBeds(days.flatMap((day) => (day.bed ? [day.bed] : [])));
  return { days, pairs: days.slice(1).map((day, index) => pair(days[index], day, proofs[index], proofs[index + 1], beds, hotels)) };
}
