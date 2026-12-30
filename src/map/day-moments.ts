import type { Coordinate, Hotel, StopPoint } from "../types";
import type { Visit } from "./base-return";
import { nearestBase } from "./bases";
import { isWork, placeAt, type DayTrace, type Place } from "./day-trace";
import { distanceMeters } from "./fuel";
import { nearestHotel } from "./hotels";
import { placeName } from "./place-name";
import { hours, moment } from "./repetition-page";
import type { PairDay } from "./repetition-rank";
import { clockOf } from "./site-days";

export const UNNAMED = "local sem cidade por perto";

/** Onde a jornada começou ou terminou, em palavras. */
export function namePlace(place: Place | null, hotels: Hotel[]): PairDay["start"] {
  const base = place && nearestBase(place.latitude, place.longitude);
  if (base) return { label: `Base ${base.name}`, base: true };
  const hotel = place && nearestHotel(place.latitude, place.longitude, hotels)?.hotel.name;
  return { label: hotel ? (/^hotel/i.test(hotel) ? hotel : `Hotel ${hotel}`) : (placeName(place) ?? UNNAMED), base: false };
}

/** O dia com a permanência num local: a Repetição de região e "Comparar dias" leem daqui os mesmos horários. */
export function pairDay({ route, workday }: DayTrace, stay: Visit, minutes: number, hotels: Hotel[]): PairDay {
  const startAt = Math.min(workday?.start ?? route[0].timestamp, stay.from);
  const endAt = Math.max(workday?.end ?? route[route.length - 1].timestamp, stay.to);
  return {
    startAt,
    start: namePlace(placeAt(route, startAt), hotels),
    arriveAt: stay.from,
    leaveAt: stay.to,
    endAt,
    end: namePlace(placeAt(route, endAt), hotels),
    minutes: Math.round(minutes),
    ...(workday?.carried ? { carried: true } : {}),
    ...(workday?.continues ? { continues: true } : {})
  };
}

export interface DayMoment {
  /** O marcador do mapa: anel na base, ponto cheio no local, anel cinza em outro lugar. */
  mark: "base" | "site" | "other";
  /** Um horário, ou dois no local: a chegada e a saída. */
  points: MomentPoint[];
  text: string;
}

/** Onde o carro estava num horário do dia, para mostrar no mapa. */
export interface MomentPoint {
  time: string;
  at: number;
  latitude: number;
  longitude: number;
  /** "14/12 às 10:08, chegou ao local". */
  label: string;
}

/** Uma parada da jornada: serviço em campo ou o almoço. São os pontos coloridos do mapa. */
export interface DayStop extends MomentPoint {
  kind: "service" | "meal";
  /** Onde almoçou, quando o lugar é conhecido. */
  place?: string;
  until: string;
  minutes: number;
}

export function dayStops({ day, stops }: Pick<DayTrace, "day" | "stops">): DayStop[] {
  return stops
    .filter((stop) => isWork(stop) || (stop.kind === "stop" && stop.meal))
    .sort((a, b) => a.timestamp - b.timestamp)
    .map((stop) => {
      const [time, until] = [clockOf(day, stop.timestamp), clockOf(day, stop.timestamp + stop.durationMinutes * 60_000)];
      return {
        kind: stop.meal ? "meal" : "service",
        ...(stop.meal && stop.place ? { place: stop.place } : {}),
        time,
        until,
        minutes: Math.round(stop.durationMinutes),
        at: stop.timestamp,
        latitude: stop.latitude,
        longitude: stop.longitude,
        label: `${dateOf(day)} às ${time}, ${stop.meal ? "almoço" : "parada de serviço"} até ${until}`
      };
    });
}

/** "5 paradas de serviço e almoço". */
export function stopsTitle(stops: readonly DayStop[]): string {
  const service = stops.filter((stop) => stop.kind === "service").length;
  const meal = stops.length > service;
  if (!service) return meal ? "Almoço" : "";
  return `${service} ${service === 1 ? "parada" : "paradas"} de serviço${meal ? " e almoço" : ""}`;
}

/** Permanência num local repetido, já com nome. */
export interface NamedStay extends Visit {
  label: string;
  minutes: number;
}

/** Até aqui, o ponto do GPS é daquele horário. */
const SAME_TIME_MS = 10 * 60_000;
const SAME_SPOT_M = 300;

/**
 * Onde o carro estava num horário. Com o rastreador mudo vale a parada que cobre o horário, ou o lugar em que ele
 * estava antes e depois do silêncio. Sem nenhum dos dois, `knownAt` é o horário do ponto mais próximo.
 */
export function positionAt({ route, stops }: Pick<DayTrace, "route" | "stops">, time: number): Place & { knownAt: number | null } {
  let nearest = route[0];
  let before: Coordinate | null = null;
  let after: Coordinate | null = null;
  for (const point of route) {
    if (Math.abs(point.timestamp - time) < Math.abs(nearest.timestamp - time)) nearest = point;
    if (point.timestamp <= time && (!before || point.timestamp > before.timestamp)) before = point;
    if (point.timestamp >= time && (!after || point.timestamp < after.timestamp)) after = point;
  }
  const spot = ({ latitude, longitude }: Place, knownAt: number | null = null) => ({ latitude, longitude, knownAt });
  if (Math.abs(nearest.timestamp - time) <= SAME_TIME_MS) return spot(nearest);
  const stop = stops.find((item) => item.kind === "stop" && !item.anchor && item.timestamp <= time && item.timestamp + (item.stayMinutes ?? item.durationMinutes) * 60_000 >= time);
  if (stop) return spot(stop);
  if (before && after && distanceMeters(before.latitude, before.longitude, after.latitude, after.longitude) <= SAME_SPOT_M) return spot(nearest);
  return spot(nearest, nearest.timestamp);
}

const dateOf = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const at = (label: string) => (label.startsWith("Base ") ? `na ${label}` : label.startsWith("a ") || label === UNNAMED ? label : `em ${label}`);

/** `visits`: passagens pela base que provam a volta, com o nome dela. `shown`: as paradas como a tela as lista. */
export function dayMoments(trace: DayTrace, stays: readonly NamedStay[], visits: ReadonlyArray<{ at: number; base: string }>, hotels: Hotel[], shown: readonly StopPoint[] = trace.stops): DayMoment[] {
  const { day, workday, route } = trace;
  if (!route.length) return [];
  const clock = (time: number) => clockOf(day, time);
  const point = (time: number, what: string): MomentPoint => {
    const { latitude, longitude, knownAt } = positionAt(trace, time);
    return { time: clock(time), at: time, latitude, longitude, label: `${dateOf(day)} às ${clock(time)}, ${what}${knownAt === null ? "" : `. Sem sinal nesse horário: posição das ${clock(knownAt)}`}` };
  };
  const whole = pairDay(trace, { from: Math.min(Infinity, ...stays.map((stay) => stay.from)), to: Math.max(-Infinity, ...stays.map((stay) => stay.to)) }, 0, hotels);
  const middle: Array<DayMoment & { order: number }> = stays.map((stay) => ({
    order: stay.from,
    mark: "site",
    points: [point(stay.from, "chegou ao local"), point(stay.to, "saiu do local")],
    text: `${stay.label}, ficou ${hours(Math.round(stay.minutes))}${(stay.to - stay.from) / 60_000 - stay.minutes > 30 ? " no total" : ""}`
  }));

  if (!stays.length) {
    const work = shown.filter(isWork).sort((a, b) => a.timestamp - b.timestamp);
    const last = work[work.length - 1];
    if (last) {
      const minutes = Math.round(work.reduce((sum, stop) => sum + stop.durationMinutes, 0));
      middle.push({
        order: work[0].timestamp,
        mark: "site",
        points: [point(work[0].timestamp, "começou o serviço"), point(last.timestamp + last.durationMinutes * 60_000, "terminou o serviço")],
        text: `${work.length} ${work.length === 1 ? "parada" : "paradas"} de serviço, ${hours(minutes)} no total`
      });
    }
  }
  // Passagem pela base que não é o começo nem o fim do dia, no dia em que aconteceu.
  for (const visit of visits) {
    if (moment(visit.at).date !== dateOf(day)) continue;
    const before = !stays.length || visit.at <= Math.min(...stays.map((stay) => stay.from));
    if (before ? whole.start.base : whole.end.base) continue;
    middle.push({ order: visit.at, mark: "base", points: [point(visit.at, `passou na ${visit.base}`)], text: `passou na ${visit.base}` });
  }
  const open = workday !== null && workday.end === null;
  return [
    whole.carried ? { mark: "other", points: [{ ...point(whole.startAt, "já vinha rodando"), time: "00:00" }], text: "já vinha rodando" } : { mark: whole.start.base ? "base" : "other", points: [point(whole.startAt, "começou")], text: `começou ${at(whole.start.label)}` },
    ...middle.sort((a, b) => a.order - b.order).map(({ mark, points, text }) => ({ mark, points, text })),
    whole.continues
      ? { mark: "other", points: [{ ...point(whole.endAt, "seguiu rodando"), time: "24:00" }], text: "seguiu depois da meia-noite" }
      : { mark: whole.end.base ? "base" : "other", points: [point(whole.endAt, open ? "último sinal" : "terminou")], text: open ? `último sinal, ${at(whole.end.label)}` : `terminou ${at(whole.end.label)}` }
  ];
}
