import type { StopPoint } from "../types";
import { LUNCH_MIN, LUNCH_REQUIRED_AFTER_MIN } from "./lunch-rule";
import type { DaySi } from "./si-rule";
import type { Workday } from "./workday";

/**
 * O almoço que o GPS não vê: a equipe para na obra de manhã e só sai à tarde, e o almoço fica dentro da parada. No dia
 * de programação normal, a regra da operação são 2 horas. Com SI não há almoço, e na dúvida nada é descontado.
 */
interface MarkedDay {
  workday: Workday | null;
  stops: StopPoint[];
}
interface When {
  /** Dia no calendário de Brasília, AAAA-MM-DD. */
  day: string;
  now: number;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
/** As 2 horas precisam caber na parada dentro desta janela. */
const FROM = 11 * HOUR;
const UNTIL = 15 * HOUR;
/** Ninguém almoça antes de trabalhar isso desde que o turno começou ou voltou do descanso. */
const AFTER = 2 * HOUR;

/** Minutos da parada que contam como trabalho: sem o almoço estimado dentro dela. */
export const workedMinutes = (stop: StopPoint) => Math.max(0, stop.durationMinutes - (stop.lunchInside ?? 0));

/** A parada em que as 2 horas cabem com mais folga; null quando o dia já tem almoço ou não pede um. */
function lunchStop({ workday, stops }: MarkedDay, { day, now }: When): StopPoint | null {
  if (!workday || workday.lunchMinutes || workday.minutes <= LUNCH_REQUIRED_AFTER_MIN) return null;
  const midnight = Date.parse(`${day}T00:00:00-03:00`);
  const until = workday.end ?? now;
  const restEnds = stops.filter((stop) => stop.rest).map((stop) => stop.timestamp + (stop.stayMinutes ?? stop.durationMinutes) * MIN);
  let best: { stop: StopPoint; room: number } | null = null;
  for (const stop of stops) {
    if (stop.kind !== "stop" || stop.anchor || stop.rest || stop.meal || stop.workshop) continue;
    const shift = Math.max(workday.start, ...restEnds.filter((end) => end <= stop.timestamp));
    const from = Math.max(stop.timestamp, midnight + FROM, shift + AFTER);
    const to = Math.min(stop.timestamp + stop.durationMinutes * MIN, midnight + UNTIL, until);
    const room = to - from;
    if (room >= LUNCH_MIN * MIN && (!best || room > best.room)) best = { stop, room };
  }
  return best?.stop ?? null;
}

/** Se vale perguntar ao SGPO se o dia tinha SI. */
export const needsSi = (marked: MarkedDay, when: When) => lunchStop(marked, when) !== null;

/** Rode por último, com a oficina já marcada: o carro parado nela não diz nada da equipe. */
export function estimateLunch<T extends MarkedDay>(marked: T, si: DaySi | null, when: When): T {
  if (si?.kind !== "normal") return marked;
  const stop = lunchStop(marked, when);
  if (!stop || !marked.workday) return marked;
  return {
    ...marked,
    workday: { ...marked.workday, minutes: marked.workday.minutes - LUNCH_MIN, lunchMinutes: LUNCH_MIN, lunchEstimated: true },
    stops: marked.stops.map((item) => (item === stop ? { ...item, lunchInside: LUNCH_MIN } : item))
  };
}
