import type { StopPoint } from "../types";
import { nearestBase, type Base } from "./bases";
import { commuteKm, isWork, pathKm, placeAt, type DayTrace, type Place } from "./day-compare";
import { distanceMeters } from "./fuel";

/** A equipe trabalhou num local, esteve na base e voltou ao mesmo local no dia seguinte. */
export interface BaseReturn {
  site: Place;
  base: Base;
  /** Saída do local, chegada à base e volta ao local. */
  leftAt: number;
  baseAt: number;
  backAt: number;
  /** Km do local até a base e da base até o local, sem os desvios. */
  km: number;
  /** Tempo de trabalho no local em cada um dos dois dias. */
  minutes: [number, number];
}

/** Folga do GPS e do tamanho da obra: até aqui é o mesmo local. */
export const SAME_SITE_M = 300;
/** Tempo no local em cada dia, e no dia de mais serviço: abaixo disso pode ser almoço ou parada na cidade. */
export const SITE_WORK_MIN = 30;
export const SITE_LONG_MIN = 60;
const DAY_MS = 86_400_000;

const near = (a: Place, b: Place) => distanceMeters(a.latitude, a.longitude, b.latitude, b.longitude) <= SAME_SITE_M;
const endOf = (stop: StopPoint) => stop.timestamp + (stop.stayMinutes ?? stop.durationMinutes) * 60_000;
const minutesOf = (stops: StopPoint[]) => stops.reduce((sum, stop) => sum + stop.durationMinutes, 0);
const byTime = (a: { timestamp: number }, b: { timestamp: number }) => a.timestamp - b.timestamp;

/** Presença na base entre dois instantes: uma parada nela ou o fim/começo da jornada ali. Só passar em frente não vale. */
function baseBetween(first: DayTrace, second: DayTrace, from: number, to: number): { base: Base; arrive: number; leave: number } | null {
  const visits: Array<{ base: Base; arrive: number; leave: number }> = [];
  const add = (place: Place | null, arrive: number, leave: number) => {
    const base = place && nearestBase(place.latitude, place.longitude);
    if (base && arrive >= from && arrive <= to) visits.push({ base, arrive, leave: Math.min(leave, to) });
  };
  for (const stop of [...first.stops, ...second.stops]) if (stop.baseName) add(stop, stop.timestamp, endOf(stop));
  const [slept, woke] = [first.workday?.end, second.workday?.start];
  if (slept != null) add(placeAt(first.route, slept), slept, slept);
  if (woke != null) add(placeAt(second.route, woke), woke, woke);
  visits.sort((a, b) => a.arrive - b.arrive);
  if (!visits.length) return null;
  const same = visits.filter((visit) => visit.base.code === visits[0].base.code);
  return { ...visits[0], leave: Math.max(...same.map((visit) => visit.leave)) };
}

/**
 * Prova de que a equipe voltou à base e retornou ao mesmo local. `sleeps` são os lugares onde o veículo dorme:
 * casa e alojamento não contam como local de trabalho. Havendo mais de um local, vale o de mais trabalho.
 */
export function baseReturn(first: DayTrace, second: DayTrace, sleeps: readonly Place[] = []): BaseReturn | null {
  if (Date.parse(second.day) - Date.parse(first.day) !== DAY_MS) return null;
  const work = ({ stops }: DayTrace) => stops.filter((stop) => isWork(stop) && !sleeps.some((place) => near(place, stop))).sort(byTime);
  const [before, after] = [work(first), work(second)];
  let best: { proof: BaseReturn; minutes: number } | null = null;
  for (const site of after) {
    const [then, now] = [before.filter((stop) => near(stop, site)), after.filter((stop) => near(stop, site))];
    const spent: [number, number] = [minutesOf(then), minutesOf(now)];
    const minutes = Math.min(...spent);
    if (minutes < SITE_WORK_MIN || Math.max(...spent) < SITE_LONG_MIN || (best && minutes <= best.minutes)) continue;
    const last = then[then.length - 1];
    const [leftAt, backAt] = [endOf(last), now[0].timestamp];
    const visit = baseBetween(first, second, leftAt, backAt);
    if (!visit) continue;
    const route = [...first.route, ...second.route];
    const km = commuteKm(pathKm(route, leftAt, visit.arrive), last, visit.base) + commuteKm(pathKm(route, visit.leave, backAt), visit.base, now[0]);
    best = { proof: { site: { latitude: site.latitude, longitude: site.longitude }, base: visit.base, leftAt, baseAt: visit.arrive, backAt, km, minutes: spent }, minutes };
  }
  return best?.proof ?? null;
}
