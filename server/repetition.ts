import hotelSeed from "../data/pois/hotels-seed.json";
import type { Coordinate, Hotel, StopPoint } from "../src/types";
import { annotateStopsWithBases } from "../src/map/bases";
import { baseReturn, usualBeds } from "../src/map/base-return";
import { compareDays } from "../src/map/day-compare";
import type { RepetitionPair } from "../src/map/repetition-rank";
import { annotateStopsWithHotels } from "../src/map/hotels";
import { markWorkday } from "../src/map/workday";
import { placeName } from "./places";
import { getRouteAvailableDays, loadVehicleDays } from "./route-report";

/**
 * Ranking da frota: equipes que trabalharam num local, voltaram à base e foram ao mesmo local no dia seguinte.
 * Cada linha traz as voltas com a prova; quem filtra por distância e soma é a tela.
 */
export interface VehicleDays {
  id: string;
  plate: string;
  name: string;
  days: Array<{ day: string; route: Coordinate[]; stops: StopPoint[]; distanceKm: number }>;
}

const rounded = ({ latitude, longitude }: { latitude: number; longitude: number }) => ({
  latitude: Number(latitude.toFixed(5)),
  longitude: Number(longitude.toFixed(5))
});
const UNNAMED = "local sem cidade por perto";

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
    const { days } = compareDays(traces, hotels);
    const sleeps = usualBeds(days.flatMap((day) => (day.bed ? [day.bed] : [])));
    traces.sort((a, b) => a.day.localeCompare(b.day));
    const pairs = traces.slice(1).flatMap((trace, index): RepetitionPair[] => {
      const proof = baseReturn(traces[index], trace, sleeps);
      if (!proof) return [];
      const { site, base, leftAt, baseAt, backAt, km, minutes } = proof;
      return [{
        from: traces[index].day,
        to: trace.day,
        shuttleKm: Number(km.toFixed(1)),
        base: { ...rounded(base), label: `Base ${base.name}` },
        site: { ...rounded(site), label: placeName(site) ?? UNNAMED },
        leftAt,
        baseAt,
        backAt,
        minutes: [Math.round(minutes[0]), Math.round(minutes[1])]
      }];
    });
    if (!pairs.length) continue;
    rows.push({ id: vehicle.id, plate: vehicle.plate, name: vehicle.name, days: days.length, pairs });
  }
  const total = (row: RepetitionRow) => row.pairs.reduce((sum, pair) => sum + pair.shuttleKm, 0);
  return rows.sort((a, b) => total(b) - total(a) || a.plate.localeCompare(b.plate));
}

/** A volta é do dia em que a equipe voltou: quem saiu do local na véspera do período também entra. */
export function inPeriod(rows: RepetitionRow[], days: readonly string[]): RepetitionRow[] {
  return rows.flatMap((row) => {
    const pairs = row.pairs.filter((pair) => days.includes(pair.to));
    return pairs.length ? [{ ...row, pairs }] : [];
  });
}

const CACHE_MS = 10 * 60_000;
/** O maior período da tela e a véspera dele. Sempre o mesmo histórico: é ele que diz onde cada equipe costuma dormir. */
const HISTORY_DAYS = 15;
let cache: { key: string; at: number; value: { days: string[]; rows: RepetitionRow[] } } | null = null;

/** Ranking dos últimos `count` dias do histórico. O cálculo da frota inteira fica guardado por alguns minutos e serve a todos os períodos. */
export async function repetitionRanking(count: number, now = Date.now()) {
  const available = await getRouteAvailableDays();
  if (!available.length) return null;
  const key = available.slice(-HISTORY_DAYS).join(",");
  if (!cache || cache.key !== key || now - cache.at >= CACHE_MS) {
    const loaded = await loadVehicleDays(HISTORY_DAYS);
    if (!loaded) return null;
    const hotels = Array.isArray(hotelSeed) ? (hotelSeed as Hotel[]) : [];
    cache = { key, at: now, value: { days: loaded.days, rows: rankRepetition(loaded.vehicles, hotels) } };
  }
  const days = cache.value.days.slice(-count);
  return { days, rows: inPeriod(cache.value.rows, days) };
}
