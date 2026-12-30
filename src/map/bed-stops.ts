import type { Hotel, StopPoint } from "../types";
import { nearestBase } from "./bases";
import { distanceMeters } from "./fuel";
import { nearestHotel } from "./hotels";
import { placeName } from "./place-name";
import { RULE_HOTELS } from "./rule-trace";

/**
 * Onde o carro dorme, pelo próprio GPS. As equipes quase nunca ficam em hotel que esteja no mapa: são casas e
 * alojamentos. Por isso vale onde o carro passou as noites, e não o que há por perto.
 */
export interface Parked {
  latitude: number;
  longitude: number;
  from: number;
  to: number;
}

export interface Bed {
  latitude: number;
  longitude: number;
  nights: number;
  /** Nome do hotel, quando há um ali; senão, a cidade. */
  label: string;
}

const BED_M = 150;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NIGHT_FROM_H = 20;
const NIGHT_HOURS = 9;
const SLEPT_MS = 3 * HOUR;
/** Uma noite só pode ser imprevisto na obra. */
const LEAST_NIGHTS = 2;
/** Posto com parada mais curta que isto é posto, mesmo ao lado de onde o carro dorme. */
const SHORT_FUEL_MIN = 90;

/** Quanto da parada caiu em cada noite (das 20h às 5h). A noite leva a data em que começou. */
function nightsIn({ from, to }: Parked): Array<[night: number, ms: number]> {
  const found: Array<[number, number]> = [];
  // Horário de Brasília: a noite do dia D começa às 20h locais, 23h em UTC.
  for (let night = Math.floor((from - 3 * HOUR) / DAY) - 1; ; night += 1) {
    const start = night * DAY + (NIGHT_FROM_H + 3) * HOUR;
    if (start >= to) return found;
    const ms = Math.min(to, start + NIGHT_HOURS * HOUR) - Math.max(from, start);
    if (ms > 0) found.push([night, ms]);
  }
}

/** Os lugares onde o carro dormiu mais de uma noite, fora da base. */
export function bedsOf(stays: readonly Parked[], hotels: Hotel[] = RULE_HOTELS): Bed[] {
  const places: Array<{ latitude: number; longitude: number; nights: Map<number, number> }> = [];
  for (const stay of stays) {
    const nights = nightsIn(stay);
    if (!nights.length || nearestBase(stay.latitude, stay.longitude)) continue;
    let place = places.find((known) => distanceMeters(known.latitude, known.longitude, stay.latitude, stay.longitude) <= BED_M);
    if (!place) places.push((place = { latitude: stay.latitude, longitude: stay.longitude, nights: new Map() }));
    for (const [night, ms] of nights) place.nights.set(night, (place.nights.get(night) ?? 0) + ms);
  }
  return places.flatMap(({ latitude, longitude, nights }) => {
    const slept = [...nights.values()].filter((ms) => ms >= SLEPT_MS).length;
    if (slept < LEAST_NIGHTS) return [];
    const label = nearestHotel(latitude, longitude, hotels, BED_M)?.hotel.name ?? placeName({ latitude, longitude }) ?? "Lugar sem cidade por perto";
    return [{ latitude, longitude, nights: slept, label }];
  });
}

/** Marca as paradas feitas onde o carro dorme. */
export function markBeds(stops: StopPoint[], beds: readonly Bed[]): StopPoint[] {
  if (!beds.length) return stops;
  return stops.map((stop) => {
    const bed = stop.kind === "stop" ? beds.find((item) => distanceMeters(item.latitude, item.longitude, stop.latitude, stop.longitude) <= BED_M) : undefined;
    return bed ? { ...stop, bed: bed.label } : stop;
  });
}

/** Para as contas de tempo: a parada onde o carro dorme não é campo nem posto vizinho. O cartão de combustível vale mais. */
export function annotateStopsWithBeds(stops: StopPoint[]): StopPoint[] {
  return stops.map((stop) => {
    if (!stop.bed || stop.kind !== "stop" || stop.anchor || stop.durationMinutes <= 0 || stop.fuelRefillId || (stop.isFuelStop && stop.durationMinutes < SHORT_FUEL_MIN)) return stop;
    return { ...stop, isFuelStop: false, fuelStationName: null, isHotelStop: true, hotelName: stop.bed };
  });
}
