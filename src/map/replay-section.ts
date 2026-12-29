import type { StopPoint } from "../types";
import { stopName } from "./day-replay";
import type { DayTrace, Place } from "./day-trace";
import { distanceMeters } from "./fuel";
import { placeName } from "./place-name";
import { pointAtPlayback, readableRoute } from "./playback";
import { clockOf } from "./site-days";
import { plausibleMeters } from "./travel";

/** Um trecho marcado na reprodução do dia: quanto durou, e quanto foi a ida, a permanência e a volta. */
type Trace = Pick<DayTrace, "day" | "route" | "stops">;

export interface SectionLeg {
  from: string;
  to: string;
  minutes: number;
  km: number;
  /** Do tempo da ida ou da volta, quanto o carro ficou parado no caminho. */
  stoppedMinutes: number;
}

export interface ReplaySection {
  from: string;
  to: string;
  minutes: number;
  km: number;
  stoppedMinutes: number;
  /** null: nesse trecho o carro não foi a lugar nenhum. */
  trip: { go: SectionLeg; stay: { place: string; minutes: number }; /** null: não voltou naquele dia. */ back: SectionLeg | null } | null;
}

const MIN = 60_000;
/** Menos longe que isto é o carro manobrando no mesmo lugar. */
const TRIP_M = 1_000;
/** A partir desta parte do caminho, uma parada já é "lá", e não no meio da ida. */
const THERE_SHARE = 0.4;
const apart = (a: Place, b: Place) => distanceMeters(a.latitude, a.longitude, b.latitude, b.longitude);
const endOf = (stop: StopPoint) => stop.timestamp + stop.durationMinutes * MIN;

/** Quando o carro passou mais perto do lugar, na primeira vez que chegou a ele depois de `after`. */
function passedNear(route: Trace["route"], place: Place, radius: number, after: number): number | null {
  // Entre dois sinais o carro anda mais de um quilômetro: mede-se até a linha, não só até os pontos.
  const scale = Math.cos((place.latitude * Math.PI) / 180);
  let best: { at: number; meters: number } | null = null;
  for (let index = 1; index < route.length; index += 1) {
    const [a, b] = [route[index - 1], route[index]];
    if (b.timestamp <= after) continue;
    const [x, y] = [(b.longitude - a.longitude) * scale, b.latitude - a.latitude];
    const size = x * x + y * y;
    const along = b.gapBefore || !size ? 1 : Math.min(1, Math.max(0, ((place.longitude - a.longitude) * scale * x + (place.latitude - a.latitude) * y) / size));
    const at = a.timestamp + (b.timestamp - a.timestamp) * along;
    const meters = apart(place, { latitude: a.latitude + (b.latitude - a.latitude) * along, longitude: a.longitude + (b.longitude - a.longitude) * along });
    if (at > after && meters <= radius && (!best || meters < best.meters)) best = { at, meters };
    // Chegou e já está se afastando, ou parou ali: a volta acabou.
    else if (best) break;
  }
  return best?.at ?? null;
}

export function sectionOf({ day, route, stops }: Trace, one: number, other: number, place: (at: Place) => string | null = placeName): ReplaySection | null {
  const shown = readableRoute(route);
  if (shown.length < 2) return null;
  const parked = stops.filter((stop) => stop.kind === "stop");
  /** Onde o carro estava num horário, entre os dois sinais vizinhos. */
  const pointAt = (at: number) => {
    const after = route.findIndex((point) => point.timestamp >= at);
    if (after <= 0) return { ...route[after < 0 ? route.length - 1 : 0], timestamp: at };
    const [a, b] = [route[after - 1], route[after]];
    const share = b.gapBefore || b.timestamp === a.timestamp ? 1 : (at - a.timestamp) / (b.timestamp - a.timestamp);
    return { latitude: a.latitude + (b.latitude - a.latitude) * share, longitude: a.longitude + (b.longitude - a.longitude) * share, timestamp: at };
  };
  /** A barra pula o tempo parado, e a posição nela escorrega para a frente: dentro de uma parada, vale o lugar dela. */
  const marked = (progress: number) => {
    const at = pointAtPlayback(shown, progress)!.timestamp;
    const stop = parked.find((item) => item.timestamp <= at + 1000 && endOf(item) >= at);
    return stop ? { latitude: stop.latitude, longitude: stop.longitude, timestamp: at } : pointAt(at);
  };
  const from = marked(Math.min(one, other));
  const to = marked(Math.max(one, other));
  if (to.timestamp <= from.timestamp) return null;

  const leg = (start: number, end: number): SectionLeg => {
    const points = route.filter((point) => point.timestamp >= start && point.timestamp <= end);
    const [first, last] = [pointAt(start), pointAt(end)];
    const path = [first, ...points, last];
    return {
      from: clockOf(day, start),
      to: clockOf(day, end),
      minutes: Math.round((end - start) / MIN),
      km: path.slice(1).reduce((sum, point, index) => sum + plausibleMeters(path[index], point), 0) / 1000,
      stoppedMinutes: Math.round(parked.reduce((sum, stop) => sum + Math.max(0, Math.min(end, endOf(stop)) - Math.max(start, stop.timestamp)), 0) / MIN)
    };
  };
  const whole = leg(from.timestamp, to.timestamp);
  const result = (trip: ReplaySection["trip"]): ReplaySection => ({ ...whole, trip });

  let far: { at: number; meters: number; place: Place } = { at: to.timestamp, meters: apart(from, to), place: to };
  for (const point of route) {
    if (point.timestamp < from.timestamp || point.timestamp > to.timestamp) continue;
    const meters = apart(from, point);
    if (meters > far.meters) far = { at: point.timestamp, meters, place: point };
  }
  if (far.meters < TRIP_M) return result(null);

  const radius = (meters: number) => Math.min(2_000, Math.max(500, meters * 0.1));
  // Com a volta dentro do trecho, o lugar é o mais longe; sem ela, é o fim marcado, e a volta é a que veio depois.
  const inside = apart(from, to) <= radius(far.meters) ? to.timestamp : null;
  const passed = passedNear(route, from, radius(far.meters), far.at);
  const round = inside !== null || (passed !== null && passed <= to.timestamp);
  const target = round ? far : { at: to.timestamp, meters: apart(from, to), place: to };
  const returned = passedNear(route, from, radius(target.meters), target.at) ?? inside;

  const limit = returned ?? Number.POSITIVE_INFINITY;
  const there = parked.filter((stop) => endOf(stop) > from.timestamp && stop.timestamp < limit && apart(from, stop) >= target.meters * THERE_SHARE);
  // Marcado só até o local, valem as paradas nele, desde a primeira chegada; no trecho de ida e volta, todas as de lá.
  const local = round ? there : there.filter((stop) => apart(target.place, stop) <= radius(target.meters));
  const arriveAt = Math.max(from.timestamp, Math.min(target.at, ...local.map((stop) => stop.timestamp)));
  const leaveAt = local.length ? Math.max(...local.map(endOf)) : arriveAt;
  // Marcado com o carro ainda parado: a ida conta de quando ele saiu.
  const waiting = parked.find((stop) => stop.timestamp <= from.timestamp + 1000 && endOf(stop) > from.timestamp && endOf(stop) < arriveAt);
  // O nome é o do lugar com mais tempo somado: a maior parada sozinha pode ter sido a do almoço.
  const spent = new Map<string, number>();
  for (const stop of local) {
    const known = stop.baseName || stop.isFuelStop || stop.isHotelStop || stop.workshop || stop.support;
    const name = (known ? stopName(stop) : place(stop)) ?? "No local";
    spent.set(name, (spent.get(name) ?? 0) + stop.durationMinutes);
  }
  const [main] = [...spent].sort((a, b) => b[1] - a[1])[0] ?? [place(target.place) ?? "No local"];
  return result({
    go: leg(waiting ? endOf(waiting) : from.timestamp, arriveAt),
    stay: { place: main, minutes: Math.round((leaveAt - arriveAt) / MIN) },
    back: returned !== null && returned > leaveAt ? leg(leaveAt, returned) : null
  });
}
