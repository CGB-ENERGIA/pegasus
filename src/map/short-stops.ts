import type { Coordinate, StopPoint } from "../types";
import { MIN_STOP_MINUTES } from "./day-insights";
import { distanceMeters } from "./fuel";

/** Paradas curtas no meio da rota: tempo demais para ser trânsito, de menos para ser um ponto do dia. */

const MIN = 60_000;
export const SHORT_STOP_MIN = 5;
export const SHORT_STOP_MAX = MIN_STOP_MINUTES - 1;
/** O GPS parado oscila dentro disto. */
const STILL_M = 80;
/** O rastreador só volta a enviar com o carro andando: o primeiro sinal da saída vem até esta distância. */
const DEPARTED_M = 200;
/** Mais rápido que isto entre dois sinais, o horário do primeiro não vale: o sinal se perdeu antes dele. */
const MAX_KMH = 130;
/** Tão perto, no lugar e no tempo, de uma parada maior, é manobra dela. */
const SAME_SPOT_M = 150;
const SAME_TIME = 10 * MIN;

const meters = (a: Pick<Coordinate, "latitude" | "longitude">, b: Pick<Coordinate, "latitude" | "longitude">) => distanceMeters(a.latitude, a.longitude, b.latitude, b.longitude);
const leftAt = (stop: StopPoint) => stop.timestamp + (stop.stayMinutes ?? stop.durationMinutes) * MIN;

/**
 * Sai do próprio percurso, e não do servidor, para valer igual no ao vivo e nos dias guardados. Silêncio do
 * rastreador que termina com o carro em outro lugar não é parada: não se sabe se ele parou.
 */
export function shortStops(route: readonly Coordinate[], stops: readonly StopPoint[], workday: { start: number; end: number | null } | null): StopPoint[] {
  const found: StopPoint[] = [];
  const longer = stops.filter((stop) => stop.kind === "stop" && !stop.anchor && stop.durationMinutes > 0);
  for (let from = 0; from < route.length; ) {
    const place = route[from];
    let to = from;
    while (to + 1 < route.length && meters(place, route[to + 1]) <= STILL_M) to += 1;
    let left = route[to].timestamp;
    const next = route[to + 1];
    if (next) {
      const away = meters(place, next);
      if (away <= DEPARTED_M) left = next.timestamp;
      else if (to > from && away / 1000 > (MAX_KMH * Math.max(0, next.timestamp - left)) / (60 * MIN)) left = route[to - 1].timestamp;
    }
    from = to + 1;

    const arrived = place.timestamp;
    const minutes = (left - arrived) / MIN;
    if (minutes < SHORT_STOP_MIN || minutes >= MIN_STOP_MINUTES) continue;
    if (workday && (arrived < workday.start || (workday.end !== null && left > workday.end))) continue;
    const maneuver = longer.some((stop) => {
      const together = meters(stop, place) <= SAME_SPOT_M && arrived <= leftAt(stop) + SAME_TIME && left >= stop.timestamp - SAME_TIME;
      return together || (arrived < leftAt(stop) && left > stop.timestamp);
    });
    if (maneuver) continue;
    found.push({
      index: 0, kind: "stop", brief: true, latitude: place.latitude, longitude: place.longitude, timestamp: arrived,
      durationMinutes: Math.min(SHORT_STOP_MAX, Math.round(minutes)), label: "", title: "Parada curta"
    });
  }
  return found;
}
