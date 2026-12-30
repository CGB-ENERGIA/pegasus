import type { Coordinate, StopPoint } from "../types";
import type { DayTrace, Place } from "./day-trace";
import { placeName } from "./place-name";
import { pointAtPlayback, progressAtStop, progressAtTimestamp, readableRoute } from "./playback";
import { clockOf } from "./site-days";

/** A reprodução de um dia na comparação: onde o carro está agora, em palavras, e as paradas na barra. */
type Trace = Pick<DayTrace, "day" | "route" | "stops">;

export interface ReplayMoment {
  time: string;
  text: string;
  /** Começo da parada em que o carro está, para acender a linha dela na lista. */
  stopAt: number | null;
}

const MIN = 60_000;
const WORK_MIN = 15;
const endOf = (stop: StopPoint) => stop.timestamp + stop.durationMinutes * MIN;

/** "em Peritoró" ou "a 7 km de Peritoró". */
const inPlace = (name: string | null) => (name ? ` ${/^a \d/.test(name) ? "" : "em "}${name}` : "");

/** Aqui toda parada tem nome, também as que a lista de serviço deixa de fora: posto, hotel, apoio, oficina. */
export function stopName(stop: StopPoint): string {
  if (stop.meal) return stop.place ? `Almoço, ${stop.place}` : "Almoço";
  if (stop.workshop) return stop.workshop.base ? `Oficina, ${stop.workshop.base}` : "Oficina";
  if (stop.baseName) return stop.baseName;
  if (stop.isFuelStop) return stop.fuelStationName ? (/^posto\b/i.test(stop.fuelStationName) ? stop.fuelStationName : `Posto ${stop.fuelStationName}`) : "Posto";
  if (stop.isHotelStop) return stop.hotelName ? (/^hotel\b/i.test(stop.hotelName) ? stop.hotelName : `Hotel ${stop.hotelName}`) : "Hotel";
  if (stop.support) return "Ponto de apoio";
  if (stop.rest) return "Descanso, fora da jornada";
  return stop.durationMinutes < WORK_MIN ? "Parada curta" : "Parada de serviço";
}

/** Um ponto do dia (parada ou horário da lista) no progresso da reprodução. */
export function replayProgress(route: Coordinate[], point: Place & { at: number; minutes?: number }): number {
  return progressAtStop(readableRoute(route), { latitude: point.latitude, longitude: point.longitude, timestamp: point.at, durationMinutes: point.minutes ?? 0 });
}

export function replayMoment({ day, route, stops }: Trace, progress: number, place: (at: Place) => string | null = placeName): ReplayMoment | null {
  const shown = readableRoute(route);
  const pose = shown.length >= 2 ? pointAtPlayback(shown, progress) : null;
  if (!pose) return null;
  const now = pose.timestamp;
  const time = clockOf(day, now);
  // Um segundo de folga: a conta do progresso não volta exata ao horário.
  const stop = stops.filter((item) => item.kind === "stop" && item.timestamp <= now + 1000 && endOf(item) >= now).sort((a, b) => b.timestamp - a.timestamp)[0];
  if (stop) {
    const name = stopName(stop);
    const where = stop.baseName || stop.workshop?.base ? null : place(stop);
    // A parada que passa do fim do percurso não tem saída conhecida.
    const until = endOf(stop) <= shown[shown.length - 1].timestamp ? ` até ${clockOf(day, endOf(stop))}` : "";
    return { time, text: `${name}${where && !name.includes(where) ? inPlace(where) : ""}${until}`, stopAt: stop.timestamp };
  }
  const next = shown.find((point) => point.timestamp > now);
  if (!pose.moving && next?.gapBefore) return { time, text: `Sem sinal até ${clockOf(day, next.timestamp)}`, stopAt: null };
  return { time, text: `${pose.moving ? "Rodando" : "Parado"}${inPlace(place(pose))}`, stopAt: null };
}

/** A primeira parada entre onde o carro estava e onde estaria no próximo quadro. */
export const nextHold = (holds: readonly number[], from: number, to: number) => holds.find((at) => at > from && at <= to) ?? null;

/** As paradas marcadas na barra; as das pontas são o começo e o fim dela. */
export function replayMarks({ route, stops }: Trace): Array<{ key: string; at: number }> {
  const shown = readableRoute(route);
  if (shown.length < 2) return [];
  return stops
    .filter((stop) => stop.kind === "stop" && progressAtTimestamp(shown, stop.timestamp) > 0)
    .map((stop) => ({ key: String(stop.timestamp), at: progressAtStop(shown, stop) }))
    .filter((mark) => mark.at > 0 && mark.at < 1)
    .sort((a, b) => a.at - b.at);
}
