import hotelSeed from "../data/pois/hotels-seed.json";
import type { Coordinate, Hotel, StopPoint } from "../src/types";
import { annotateStopsWithBases } from "../src/map/bases";
import { compareDays, type SleepKind } from "../src/map/day-compare";
import { annotateStopsWithHotels } from "../src/map/hotels";
import { markWorkday } from "../src/map/workday";
import { placeName } from "./places";
import { getRouteAvailableDays, loadVehicleDays } from "./route-report";

/**
 * Ranking da frota: equipes que voltaram à mesma região em dias seguidos. Cada linha traz as trocas
 * de dia em que isso aconteceu; quem filtra por distância e soma é a tela.
 */
export interface VehicleDays {
  id: string;
  plate: string;
  name: string;
  days: Array<{ day: string; route: Coordinate[]; stops: StopPoint[]; distanceKm: number }>;
}

export interface NamedPlace {
  latitude: number;
  longitude: number;
  label: string;
}

const rounded = ({ latitude, longitude }: { latitude: number; longitude: number }) => ({
  latitude: Number(latitude.toFixed(5)),
  longitude: Number(longitude.toFixed(5))
});
const UNNAMED = "local sem cidade por perto";

export interface RepetitionPair {
  from: string;
  to: string;
  /** Km entre a área e o lugar de dormir: a volta do primeiro dia mais a ida do segundo. */
  shuttleKm: number;
  slept: SleepKind | null;
  bed: NamedPlace | null;
  /** Centro do trabalho do segundo dia. */
  area: NamedPlace | null;
  /** Parte do trabalho do segundo dia a menos de 2 km do trabalho do primeiro. */
  sharedShare: number;
}

export interface RepetitionRow {
  id: string;
  plate: string;
  name: string;
  /** Dias com percurso e trabalho, dentro do período. */
  days: number;
  pairs: RepetitionPair[];
}

export function rankRepetition(vehicles: VehicleDays[], hotels: Hotel[]): RepetitionRow[] {
  const rows: RepetitionRow[] = [];
  for (const vehicle of vehicles) {
    const traces = vehicle.days
      .filter((day) => day.route.length > 1)
      .map((day) => {
        const stops = annotateStopsWithBases(annotateStopsWithHotels(day.stops, hotels), undefined);
        const { workday, stops: marked } = markWorkday(stops, { day: day.day, now: Date.now(), moved: true, route: day.route });
        return { day: day.day, route: day.route, stops: marked, workday, distanceKm: day.distanceKm };
      });
    if (traces.length < 2) continue;
    const { days, pairs } = compareDays(traces, hotels);
    const repeated = pairs
      .filter((pair) => pair.verdict === "repeated" && pair.consecutive && pair.shuttleKm !== null)
      .map((pair): RepetitionPair => ({
        from: pair.from,
        to: pair.to,
        shuttleKm: Number(pair.shuttleKm!.toFixed(1)),
        slept: pair.slept,
        // Base e hotel têm nome próprio; o resto é dito pela cidade mais próxima.
        bed: pair.bed && { ...rounded(pair.bed), label: pair.slept === "other" ? (placeName(pair.bed) ?? UNNAMED) : pair.bed.label },
        area: pair.area && { ...rounded(pair.area), label: placeName(pair.area) ?? UNNAMED },
        sharedShare: Number((pair.sharedShare ?? 0).toFixed(2))
      }));
    if (!repeated.length) continue;
    rows.push({ id: vehicle.id, plate: vehicle.plate, name: vehicle.name, days: days.length, pairs: repeated });
  }
  const total = (row: RepetitionRow) => row.pairs.reduce((sum, pair) => sum + pair.shuttleKm, 0);
  return rows.sort((a, b) => total(b) - total(a) || a.plate.localeCompare(b.plate));
}

const CACHE_MS = 10 * 60_000;
let cache: { key: string; at: number; value: { days: string[]; rows: RepetitionRow[] } } | null = null;

/** Ranking dos últimos `count` dias do histórico. Guardado por alguns minutos: calcular a frota inteira é caro. */
export async function repetitionRanking(count: number, now = Date.now()) {
  const available = await getRouteAvailableDays();
  if (!available.length) return null;
  const key = available.slice(-count).join(",");
  if (cache && cache.key === key && now - cache.at < CACHE_MS) return cache.value;
  const loaded = await loadVehicleDays(count);
  if (!loaded) return null;
  const hotels = Array.isArray(hotelSeed) ? (hotelSeed as Hotel[]) : [];
  const value = { days: loaded.days, rows: rankRepetition(loaded.vehicles, hotels) };
  cache = { key: loaded.days.join(","), at: now, value };
  return value;
}
