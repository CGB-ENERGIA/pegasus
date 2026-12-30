import type { Coordinate, StopPoint } from "../types";
import { distanceMeters } from "./fuel";
import { stopPeriod, type TimelineItem } from "./history-timeline";
import { SAME_STOP_M, STOPPED_KMH, type LastSignal, type TimelineEntry } from "./last-signal";
import { workedMinutes } from "./estimated-lunch";
import { formatWorkdayDuration, type Workday } from "./workday";
import { workshopReason } from "./workshop";

/** O dia de um veículo como se lê: onde esteve, quanto ficou e quanto rodou entre um lugar e outro. */

export type HistoryTone = "moving" | "onPlan" | "offPlan" | "workshop" | "field" | "base" | "fuel" | "hotel" | "support" | "meal" | "silent" | "rest" | "edge" | "brief";

/** Parada curta dentro de um trecho. */
export interface HistoryBrief {
  key: string;
  time: string;
  title: string;
  duration: string;
  stop: StopPoint;
}

export interface HistoryPlace {
  kind: "place";
  key: string;
  time: string;
  title: string;
  note: string;
  duration: string | null;
  /** "parado até 08:42", ou "ainda parado às 11:52" na última notícia do veículo. */
  stay: string | null;
  tone: HistoryTone;
  /** O rastreador parou de enviar aqui. */
  silent: boolean;
  /** O que o mapa abre no clique. */
  stop: StopPoint;
}

export interface HistoryTrip {
  kind: "trip";
  key: string;
  km: number;
  minutes: number;
  /** Parte dos km sem caminho registrado: o GPS pulou de um ponto ao outro. */
  lostKm: number;
  /** Salto que não cabe no tempo do trecho nem mudou o veículo de lugar: erro de posição, fora dos km. */
  glitchKm: number;
  /** O veículo mudou de lugar mais rápido do que daria: a distância vale, o horário registrado não. */
  timeUnsure: boolean;
  /** Paradas de 5 a 14 min no caminho, e a parte de `minutes` que foi delas. */
  brief: HistoryBrief[];
  briefMinutes: number;
  /** O dia inteiro foi um trajeto só. */
  onlyLeg: boolean;
}

export type HistoryRow = HistoryPlace | HistoryTrip;

export interface DayHistory {
  before: string | null;
  after: string | null;
  rows: HistoryRow[];
  /** Paradas dentro da jornada, sem o almoço e o descanso. */
  parked: { minutes: number; count: number };
  /** Rodado antes de a jornada começar ou depois de terminar: entra na distância do dia, não nos trechos. */
  outsideKm: number;
  /** O dia em ordem, para a barra do topo; vazia quando o veículo não rodou. */
  bar: Array<{ tone: HistoryTone; minutes: number }>;
}

type At = { latitude: number; longitude: number; timestamp: number };
export interface HistoryNames {
  /** "Base Bacabal" quando o ponto é numa base. */
  base: (at: At) => string | null;
  hotel: (at: At) => string | null;
  /** "Bom Lugar" ou "a 11 km de Bom Lugar". */
  place: (at: At) => string | null;
}

interface Input {
  entries: readonly TimelineEntry[];
  workday: Workday | null;
  /** O veículo não rodou no dia. */
  idle: boolean;
  now: number;
  names: HistoryNames;
  route?: readonly Coordinate[];
  /** Paradas curtas do dia; vazio quando estão escondidas. */
  brief?: readonly StopPoint[];
  timeZone?: string;
}

const MIN = 60_000;
/** Mais rápido que isto não é estrada: ou a posição ou o horário está errado. */
const MAX_TRIP_KMH = 130;

export const historyDuration = (minutes: number) => (minutes < 60 ? `${Math.round(minutes)} min` : formatWorkdayDuration(Math.round(minutes)));
const distance = (meters: number) => (meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km`);
const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase("pt-BR") + value.slice(1);
const coordinates = (at: At) => `${at.latitude.toFixed(5)}, ${at.longitude.toFixed(5)}`;
const leftAt = (stop: StopPoint) => (stop.kind === "stop" ? stop.timestamp + (stop.stayMinutes ?? stop.durationMinutes) * MIN : stop.timestamp);

function toneOf(stop: StopPoint, role: TimelineItem["role"]): HistoryTone {
  if (role === "start" || role === "end") return "edge";
  if (role === "rest" || stop.rest) return "rest";
  if (stop.meal) return "meal";
  if (stop.workshop) return "workshop";
  if (stop.support) return "support";
  if (stop.plan) return stop.plan.inside ? "onPlan" : "offPlan";
  if (stop.baseName) return "base";
  if (stop.isFuelStop) return "fuel";
  if (stop.isHotelStop) return "hotel";
  return "field";
}

function whatOf(stop: StopPoint): string | null {
  if (stop.workshop && !stop.meal) return `${stop.rest ? "Na oficina, fora da jornada" : "Na oficina"}: ${workshopReason(stop.workshop)}`;
  if (stop.rest) return "Descanso, fora da jornada";
  if (stop.meal) return "Almoço, fora da jornada";
  if (stop.support) return "Ponto de apoio";
  if (stop.plan) return stop.plan.inside ? `Na programação, a ${distance(stop.plan.distanceM)} da obra` : `Fora da programação, a ${distance(stop.plan.distanceM)} da obra mais próxima`;
  if (stop.baseName) return "Na base";
  if (stop.isFuelStop) return stop.fuelLiters && stop.fuelLiters > 0 ? `Abasteceu ${stop.fuelLiters.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} L` : "No posto";
  if (stop.isHotelStop) return "No hotel";
  return null;
}

function kmOutside(route: readonly Coordinate[], workday: Workday | null): number {
  if (!workday) return 0;
  let meters = 0;
  for (let index = 1; index < route.length; index += 1) {
    const [a, b] = [route[index - 1], route[index]];
    // Folga de um minuto: o começo e o fim da jornada são arredondados.
    const outside = b.timestamp <= workday.start + MIN || (workday.end !== null && a.timestamp >= workday.end - MIN);
    if (outside) meters += distanceMeters(a.latitude, a.longitude, b.latitude, b.longitude);
  }
  return meters / 1000;
}

export function dayHistory({ entries, workday, idle, now, names, route = [], brief = [], timeZone }: Input): DayHistory {
  const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone });
  const whereOf = (at: At) => {
    const place = names.place(at);
    return place ? capitalize(place) : coordinates(at);
  };
  const titleOf = (stop: StopPoint, role: TimelineItem["role"]) => {
    if (role === "start" || role === "end") return names.base(stop) ?? names.hotel(stop) ?? whereOf(stop);
    const base = stop.workshop?.base ?? stop.baseName;
    if (base) return base;
    if (stop.place) return stop.place;
    if (stop.isFuelStop && stop.fuelStationName) return /^posto\b/i.test(stop.fuelStationName) ? stop.fuelStationName : `Posto ${stop.fuelStationName}`;
    if (stop.isHotelStop && stop.hotelName) return stop.hotelName;
    return whereOf(stop);
  };
  const noteOf = (stop: StopPoint, role: TimelineItem["role"], number: number | null) => {
    if (idle) return "Sem movimentação no dia";
    if (role === "start") return workday?.carried ? "Já estava rodando na virada do dia" : workday?.arrived ? "Primeiro sinal do dia" : workday ? "Saiu para o trabalho" : "Início do percurso";
    if (role === "end") return workday?.continues ? "O turno segue no dia seguinte" : workday ? "Chegou" : "Fim do percurso";
    const what = [whatOf(stop), stop.lunchInside ? `almoço estimado de ${historyDuration(stop.lunchInside)}` : null].filter(Boolean).join(", ") || null;
    return number === null ? (what ?? "Parada") : what ? `Ponto ${number} · ${what}` : `Ponto ${number}`;
  };
  const signalNote = (signal: LastSignal) => {
    const speed = signal.speed >= 5 ? `rodando a ${Math.round(signal.speed)} km/h` : "parado";
    return `${signal.silent ? "Último sinal" : "Última posição"}, ${speed}, há ${historyDuration(Math.max(0, (now - signal.timestamp) / MIN))}`;
  };

  const rows: HistoryRow[] = [];
  const bar: DayHistory["bar"] = [];
  let before: string | null = null;
  let after: string | null = null;
  let parked = { minutes: 0, count: 0 };
  let left: number | null = null;
  let from: At | null = null;
  let started = false;
  let ended = false;
  let lostMeters = 0;
  let leg: Extract<TimelineEntry, { kind: "leg" }> | null = null;

  /** Fecha o deslocamento até `to`: o que foi medido mais os saltos que aconteceram nele. */
  const travel = (next: At) => {
    if (left !== null) {
      const minutes = Math.round((next.timestamp - left) / MIN);
      const measured = leg?.km ?? 0;
      const lost = lostMeters / 1000;
      const since = left;
      const pauses = leg || lost > 0 ? brief.filter((stop) => stop.timestamp >= since && leftAt(stop) <= next.timestamp) : [];
      if (leg || lost > 0) {
        const inTime = minutes > 0 && measured + lost <= (MAX_TRIP_KMH * minutes) / 60;
        // Chegou a um lugar que o trecho medido não alcança: o salto aconteceu, só foi registrado tarde.
        const moved = from ? distanceMeters(from.latitude, from.longitude, next.latitude, next.longitude) / 1000 : 0;
        const possible = inTime || moved > measured + 1;
        rows.push({
          kind: "trip", key: `trip-${left}`, km: measured + (possible ? lost : 0), minutes: Math.max(0, minutes),
          lostKm: possible ? lost : 0, glitchKm: possible ? 0 : lost, timeUnsure: possible && !inTime && lost > 0, onlyLeg: leg?.onlyLeg ?? false,
          brief: pauses.map((stop) => ({ key: `brief-${stop.timestamp}`, time: clock.format(stop.timestamp), title: titleOf(stop, "stop"), duration: historyDuration(stop.durationMinutes), stop })),
          briefMinutes: pauses.reduce((sum, stop) => sum + stop.durationMinutes, 0)
        });
      }
      // As curtas saem do tempo rodando; o que sobra continua somando o trecho inteiro.
      let used = 0;
      for (const stop of pauses) {
        const begin = Math.max(used, Math.round((stop.timestamp - since) / MIN));
        const length = Math.min(stop.durationMinutes, minutes - begin);
        if (length <= 0) continue;
        if (begin > used) bar.push({ tone: "moving", minutes: begin - used });
        bar.push({ tone: "brief", minutes: length });
        used = begin + length;
      }
      if (minutes > used) bar.push({ tone: "moving", minutes: minutes - used });
    }
    leg = null;
    lostMeters = 0;
  };

  for (const entry of entries) {
    if (entry.kind === "leg") {
      leg = entry;
      continue;
    }
    if (entry.kind === "signal") {
      const { signal } = entry;
      const last = rows[rows.length - 1];
      const parking = last?.kind === "place" && last.stop.kind === "stop" && last.tone !== "meal" && last.tone !== "rest" ? last : null;
      const still =
        parking !== null && !leg && !lostMeters && signal.speed < STOPPED_KMH && left !== null && signal.timestamp > left &&
        distanceMeters(parking.stop.latitude, parking.stop.longitude, signal.latitude, signal.longitude) <= SAME_STOP_M;
      if (parking && still) {
        // O trajeto registrado termina antes da última posição: o veículo continuou no mesmo lugar.
        const minutes = Math.round((signal.timestamp - parking.stop.timestamp) / MIN);
        const more = minutes - parking.stop.durationMinutes;
        parking.duration = historyDuration(minutes);
        parking.stay = `ainda parado às ${clock.format(signal.timestamp)}`;
        bar[bar.length - 1].minutes += more;
        parked = { ...parked, minutes: parked.minutes + more };
        if (!signal.silent) {
          left = null;
          continue;
        }
      } else travel(signal);
      const stop: StopPoint = { index: 0, kind: "end", latitude: signal.latitude, longitude: signal.longitude, timestamp: signal.timestamp, durationMinutes: 0, label: "", title: "", lastSignal: true };
      rows.push({
        kind: "place", key: "signal", time: clock.format(signal.timestamp), title: names.base(stop) ?? whereOf(stop), note: signalNote(signal), duration: null, stay: null,
        tone: signal.silent ? "silent" : "edge", silent: signal.silent, stop
      });
      const mute = Math.round((now - signal.timestamp) / MIN);
      if (signal.silent && mute > 0) bar.push({ tone: "silent", minutes: mute });
      left = null;
      continue;
    }
    const { point, role, number } = entry.item;
    if (role === "jump") {
      lostMeters += point.jumpMeters ?? 0;
      continue;
    }
    // Marcações do relatório sem parada: o trajeto passa por elas.
    if (role === "other" && point.anchor) continue;
    if (role === "rest" && !idle && (!started || ended)) {
      const where = titleOf(point, role);
      if (ended) after = `${where}, desde ${clock.format(point.timestamp)}`;
      else before = `${where}, ${stopPeriod(point, timeZone) ?? clock.format(point.timestamp)}`;
      continue;
    }

    travel(point);
    started = true;
    from = point;
    const tone = toneOf(point, role);
    const title = titleOf(point, role);
    const last = rows[rows.length - 1];
    // Sem movimento, o início e o fim são o mesmo lugar: uma linha basta.
    if (idle && last?.kind === "place" && last.title === title) continue;
    const minutes = role === "start" || role === "end" ? 0 : Math.max(0, point.durationMinutes);
    rows.push({
      kind: "place", key: `${role}-${point.index}-${point.timestamp}`, time: clock.format(point.timestamp), title, note: noteOf(point, role, number),
      duration: minutes > 0 && !idle ? historyDuration(minutes) : null, stay: minutes > 0 && !idle ? `parado até ${clock.format(point.timestamp + minutes * MIN)}` : null, tone, silent: false, stop: point
    });
    if (minutes > 0) {
      // O almoço estimado divide a parada na barra; a hora certa dele não se sabe, então vai no meio.
      const lunch = minutes - workedMinutes(point);
      const half = Math.floor((minutes - lunch) / 2);
      if (lunch > 0) bar.push({ tone, minutes: half }, { tone: "meal", minutes: lunch }, { tone, minutes: minutes - lunch - half });
      else bar.push({ tone, minutes });
      if (tone !== "rest" && tone !== "meal") parked = { minutes: parked.minutes + minutes - lunch, count: parked.count + 1 };
    }
    left = role === "end" ? null : leftAt(point);
    if (role === "end") ended = true;
  }
  return { before, after, rows, outsideKm: idle ? 0 : kmOutside(route, workday), parked: idle ? { minutes: 0, count: 0 } : parked, bar: idle ? [] : bar };
}
