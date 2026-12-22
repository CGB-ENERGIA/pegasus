import type { Hotel } from "../types";
import type { Visit } from "./base-return";
import { nearestBase } from "./bases";
import { isWork, placeAt, type DayTrace, type Place } from "./day-trace";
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
  time: string;
  text: string;
}

/** Permanência num local repetido, já com nome. */
export interface NamedStay extends Visit {
  label: string;
  minutes: number;
}

const dateOf = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const at = (label: string) => (label.startsWith("Base ") ? `na ${label}` : label.startsWith("a ") || label === UNNAMED ? label : `em ${label}`);

/** `visits`: passagens pela base que provam a volta, com o nome dela. */
export function dayMoments(trace: DayTrace, stays: readonly NamedStay[], visits: ReadonlyArray<{ at: number; base: string }>, hotels: Hotel[]): DayMoment[] {
  const { day, workday, route } = trace;
  if (!route.length) return [];
  const clock = (time: number) => clockOf(day, time);
  const whole = pairDay(trace, { from: Math.min(Infinity, ...stays.map((stay) => stay.from)), to: Math.max(-Infinity, ...stays.map((stay) => stay.to)) }, 0, hotels);
  const middle: Array<DayMoment & { order: number }> = stays.map((stay) => ({
    order: stay.from,
    mark: "site",
    time: `${clock(stay.from)} às ${clock(stay.to)}`,
    text: `${stay.label}, ficou ${hours(Math.round(stay.minutes))}${(stay.to - stay.from) / 60_000 - stay.minutes > 30 ? " no total" : ""}`
  }));

  if (!stays.length) {
    const work = trace.stops.filter(isWork).sort((a, b) => a.timestamp - b.timestamp);
    const last = work[work.length - 1];
    if (last) {
      const minutes = Math.round(work.reduce((sum, stop) => sum + stop.durationMinutes, 0));
      middle.push({
        order: work[0].timestamp,
        mark: "site",
        time: `${clock(work[0].timestamp)} às ${clock(last.timestamp + last.durationMinutes * 60_000)}`,
        text: `${work.length} ${work.length === 1 ? "parada" : "paradas"} de serviço, ${hours(minutes)} no total`
      });
    }
  }
  // Passagem pela base que não é o começo nem o fim do dia, no dia em que aconteceu.
  for (const visit of visits) {
    if (moment(visit.at).date !== dateOf(day)) continue;
    const before = !stays.length || visit.at <= Math.min(...stays.map((stay) => stay.from));
    if (before ? whole.start.base : whole.end.base) continue;
    middle.push({ order: visit.at, mark: "base", time: clock(visit.at), text: `passou na ${visit.base}` });
  }
  const open = workday !== null && workday.end === null;
  return [
    whole.carried ? { mark: "other", time: "00:00", text: "já vinha rodando" } : { mark: whole.start.base ? "base" : "other", time: clock(whole.startAt), text: `começou ${at(whole.start.label)}` },
    ...middle.sort((a, b) => a.order - b.order).map(({ mark, time, text }) => ({ mark, time, text })),
    whole.continues
      ? { mark: "other", time: "24:00", text: "seguiu depois da meia-noite" }
      : { mark: whole.end.base ? "base" : "other", time: clock(whole.endAt), text: open ? `último sinal, ${at(whole.end.label)}` : `terminou ${at(whole.end.label)}` }
  ];
}
