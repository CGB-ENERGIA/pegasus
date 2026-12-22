import type { Coordinate, StopPoint } from "../types";
import { nearestBase, type Base } from "./bases";
import { commuteKm, isWork, pathKm, placeAt, type DayTrace, type Place } from "./day-trace";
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
  /** As duas metades de `km`: do local à base e da base ao local. */
  kmBack: number;
  kmOut: number;
  /** Primeira chegada e última saída do local em cada dia. */
  stays: [Visit, Visit];
  /** Tempo no local em cada um dos dois dias, pelos pontos do GPS. */
  minutes: [number, number];
}

/** A obra anda ao longo da rede de um dia para o outro: até aqui é o mesmo local. */
export const SAME_SITE_M = 1_000;
/** Casa e alojamento são um ponto só. */
const SLEEP_M = 300;
/** Tempo no local em cada dia, e no dia de mais serviço: abaixo disso pode ser uma parada na cidade. */
export const SITE_WORK_MIN = 30;
export const SITE_LONG_MIN = 60;
/** Menos que isso é passagem pela estrada, tanto no local quanto na base. */
const SITE_VISIT_MIN = 10;
const BASE_VISIT_MIN = 5;
const MIN = 60_000;
const DAY_MS = 86_400_000;
const DEGREE_M = 111_320;

const near = (a: Place, b: Place, meters = SAME_SITE_M) =>
  // A conta barata primeiro: quase todos os pontos do dia estão longe.
  Math.abs(a.latitude - b.latitude) * DEGREE_M <= meters * 1.01 && distanceMeters(a.latitude, a.longitude, b.latitude, b.longitude) <= meters;
const endOf = (stop: StopPoint) => stop.timestamp + (stop.stayMinutes ?? stop.durationMinutes) * MIN;

/** Permanência num lugar. */
export interface Visit {
  from: number;
  to: number;
}
const total = (visits: Visit[]) => Math.round(visits.reduce((sum, { from, to }) => sum + to - from, 0) / MIN);

/**
 * Permanências num lugar dentro da jornada. Usa os pontos do GPS e não só as paradas: com o rastreador em silêncio
 * a parada acaba antes de o carro sair, e a mais longa do dia pode estar marcada como almoço.
 */
function visitsOf(day: DayTrace, inside: (place: Place) => boolean, leastMinutes: number): Visit[] {
  const start = day.workday?.start ?? -Infinity;
  const end = day.workday?.end ?? Infinity;
  const spans: Visit[] = [];
  const add = (from: number, to: number) => {
    const span = { from: Math.max(from, start), to: Math.min(to, end) };
    if (span.to > span.from) spans.push(span);
  };
  let previous: Coordinate | null = null;
  for (const point of day.route) {
    const current: Coordinate | null = inside(point) ? point : null;
    if (previous && current && !current.gapBefore) add(previous.timestamp, current.timestamp);
    previous = current;
  }
  for (const stop of day.stops) if (stop.kind === "stop" && !stop.rest && !stop.anchor && inside(stop)) add(stop.timestamp, endOf(stop));
  spans.sort((a, b) => a.from - b.from);
  const visits: Visit[] = [];
  for (const span of spans) {
    const last = visits[visits.length - 1];
    if (last && span.from <= last.to) last.to = Math.max(last.to, span.to);
    else visits.push({ ...span });
  }
  return visits.filter(({ from, to }) => to - from >= leastMinutes * MIN);
}

/** Presença na base entre dois instantes: uma permanência nela ou o fim/começo da jornada ali. Só passar em frente não vale. */
function baseBetween(first: DayTrace, second: DayTrace, from: number, to: number): { base: Base; arrive: number; leave: number } | null {
  const visits: Array<{ base: Base; arrive: number; leave: number }> = [];
  const add = (place: Place | null, arrive: number, leave: number) => {
    const base = place && nearestBase(place.latitude, place.longitude);
    if (base && arrive >= from && arrive <= to) visits.push({ base, arrive, leave: Math.min(leave, to) });
  };
  for (const day of [first, second]) {
    for (const stop of day.stops) if (stop.baseName) add(stop, stop.timestamp, endOf(stop));
    let entered: Coordinate | null = null;
    let last: Coordinate | null = null;
    const close = () => {
      if (entered && last && last.timestamp - entered.timestamp >= BASE_VISIT_MIN * MIN) add(entered, entered.timestamp, last.timestamp);
      entered = last = null;
    };
    for (const point of day.route) {
      if (point.timestamp < from || point.timestamp > to) continue;
      if (point.gapBefore || !nearestBase(point.latitude, point.longitude)) close();
      if (!nearestBase(point.latitude, point.longitude)) continue;
      entered ??= point;
      last = point;
    }
    close();
  }
  const [slept, woke] = [first.workday?.end, second.workday?.start];
  if (slept != null) add(placeAt(first.route, slept), slept, slept);
  if (woke != null) add(placeAt(second.route, woke), woke, woke);
  visits.sort((a, b) => a.arrive - b.arrive);
  if (!visits.length) return null;
  const same = visits.filter((visit) => visit.base.code === visits[0].base.code);
  return { ...visits[0], leave: Math.max(...same.map((visit) => visit.leave)) };
}

/** Casa e alojamento: onde o veículo dormiu mais de uma noite. Uma virada na obra não a transforma em casa. */
export function usualBeds(beds: readonly Place[]): Place[] {
  return beds.filter((bed) => beds.filter((other) => near(bed, other, SLEEP_M)).length > 1);
}

interface SiteStay {
  site: Place;
  leftAt: number;
  backAt: number;
  minutes: [number, number];
  stays: [Visit, Visit];
}

/** Locais em que a equipe trabalhou nos dois dias, do de mais tempo ao de menos. */
function sharedSites(first: DayTrace, second: DayTrace, sleeps: readonly Place[]): SiteStay[] {
  const home = (place: Place) => sleeps.some((bed) => near(bed, place, SLEEP_M));
  const work = [...first.stops, ...second.stops].filter((stop) => isWork(stop) && !home(stop));
  const found = work.flatMap((center) => {
    const spent = [first, second].map((day) => total(visitsOf(day, (place) => near(place, center) && !home(place), SITE_VISIT_MIN)));
    const least = Math.min(...spent);
    return least < SITE_WORK_MIN || Math.max(...spent) < SITE_LONG_MIN ? [] : [{ center, least }];
  });
  return found
    .sort((a, b) => b.least - a.least)
    .map(({ center }) => {
      // As pontas da obra: a equipe só saiu do local depois do último ponto dela.
      const front = work.filter((stop) => near(stop, center));
      const atSite = (place: Place) => front.some((stop) => near(place, stop)) && !home(place);
      const [then, now] = [visitsOf(first, atSite, SITE_VISIT_MIN), visitsOf(second, atSite, SITE_VISIT_MIN)];
      return {
        site: { latitude: center.latitude, longitude: center.longitude },
        leftAt: then[then.length - 1].to,
        backAt: now[0].from,
        minutes: [total(then), total(now)],
        stays: [{ from: then[0].from, to: then[then.length - 1].to }, { from: now[0].from, to: now[now.length - 1].to }]
      };
    });
}

/** O local em que a equipe trabalhou nos dois dias, tenha ou não voltado à base entre eles. */
export function sameSite(first: DayTrace, second: DayTrace, sleeps: readonly Place[] = []): SiteStay | null {
  return sharedSites(first, second, sleeps)[0] ?? null;
}

/**
 * Prova de que a equipe voltou à base e retornou ao mesmo local. `sleeps` são os lugares onde o veículo costuma dormir:
 * casa e alojamento não contam como local de trabalho. Havendo mais de um local, vale o de mais tempo nos dois dias.
 */
export function baseReturn(first: DayTrace, second: DayTrace, sleeps: readonly Place[] = []): BaseReturn | null {
  if (Date.parse(second.day) - Date.parse(first.day) !== DAY_MS) return null;
  for (const stay of sharedSites(first, second, sleeps)) {
    const visit = baseBetween(first, second, stay.leftAt, stay.backAt);
    if (!visit) continue;
    const route = [...first.route, ...second.route];
    const kmBack = commuteKm(pathKm(route, stay.leftAt, visit.arrive), stay.site, visit.base);
    const kmOut = commuteKm(pathKm(route, visit.leave, stay.backAt), visit.base, stay.site);
    return { ...stay, base: visit.base, baseAt: visit.arrive, km: kmBack + kmOut, kmBack, kmOut };
  }
  return null;
}
