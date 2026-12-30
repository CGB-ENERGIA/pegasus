import type { Hotel, StopPoint } from "../types";
import { baseReturn, sameSite, usualBeds, type BaseReturn, type Visit } from "./base-return";
import { nearestBase } from "./bases";
import { distanceMeters } from "./fuel";
import { insightOfDay, type DayInsight } from "./day-insights";
import { UNNAMED, dayMoments, dayStops, type DayMoment, type DayStop, type NamedStay } from "./day-moments";
import { isWork, pathKm, placeAt, type DayTrace, type Place } from "./day-trace";
import { nearestHotel } from "./hotels";
import { placeName } from "./place-name";
import { SITE_GROUP_M } from "./repetition-rank";
import { RULE_HOTELS } from "./rule-trace";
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

/** O dia com os momentos dele, do começo ao fim, como na lista da Repetição de região. */
export interface ComparedDay extends DaySummary {
  moments: DayMoment[];
  stops: DayStop[];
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
  /** O local em comum, com o tempo e a permanência em cada dia. */
  site: Place | null;
  minutes: [number, number] | null;
  stays: [Visit, Visit] | null;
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
    site: same?.site ?? null,
    minutes: same?.minutes ?? null,
    stays: same?.stays ?? null,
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
export function compareDays(traces: DayTrace[], hotels: Hotel[], sleeps?: readonly Place[], rule: DayTrace[] = traces): { days: ComparedDay[]; pairs: PairSummary[] } {
  const sorted = inOrder(traces);
  const proofs = inOrder(rule);
  const days = summarizeDays(sorted, hotels);
  const beds = sleeps ?? usualBeds(days.flatMap((day) => (day.bed ? [day.bed] : [])));
  const pairs = days.slice(1).map((day, index) => pair(days[index], day, proofs[index], proofs[index + 1], beds, hotels));

  // A mesma obra tem um nome só, mesmo quando a cidade mais próxima muda de um dia para o outro. As voltas provadas
  // vêm primeiro, para os locais se agruparem como na Repetição de região.
  const groups: Array<{ sites: Place[]; label: string }> = [];
  const groupOf = (site: Place) => {
    const known = groups.findIndex((group) => group.sites.some((other) => distanceMeters(other.latitude, other.longitude, site.latitude, site.longitude) <= SITE_GROUP_M));
    if (known >= 0) groups[known].sites.push(site);
    return known >= 0 ? known : groups.push({ sites: [site], label: placeName(site) ?? UNNAMED }) - 1;
  };
  const staysOfDay = days.map(() => new Map<number, NamedStay & { proven: boolean }>());
  const ordered = pairs.map((item, index) => ({ item, index })).sort((a, b) => Number(b.item.proof !== null) - Number(a.item.proof !== null) || a.index - b.index);
  for (const { item, index } of ordered) {
    const { site, stays, minutes } = item;
    if (!site || !stays || !minutes) continue;
    const id = groupOf(site);
    const proven = item.proof !== null;
    stays.forEach((stay, side) => {
      const day = staysOfDay[index + side];
      const own = day.get(id);
      // Permanência só do "mesmo local, sem base" não mexe na que tem prova: a lista não a conhece.
      if (own?.proven && !proven) return;
      day.set(id, {
        label: groups[id].label,
        proven,
        from: Math.min(own?.from ?? Infinity, stay.from),
        to: Math.max(own?.to ?? -Infinity, stay.to),
        minutes: Math.max(own?.minutes ?? 0, minutes[side])
      });
    });
  }

  return {
    days: days.map((day, index) => {
      const visits = [pairs[index - 1], pairs[index]].flatMap((item) => (item?.proof ? [{ at: item.proof.baseAt, base: `Base ${item.proof.base.name}` }] : []));
      return { ...day, moments: dayMoments(proofs[index], [...staysOfDay[index].values()], visits, RULE_HOTELS, sorted[index].stops), stops: dayStops(sorted[index]) };
    }),
    pairs
  };
}
