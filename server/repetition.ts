import type { Hotel } from "../src/types";
import { baseReturn, usualBeds, type Visit } from "../src/map/base-return";
import { nearestBase } from "../src/map/bases";
import { summarizeDays } from "../src/map/day-compare";
import { placeAt, type DayTrace, type Place } from "../src/map/day-trace";
import { nearestHotel } from "../src/map/hotels";
import type { PairDay, RepetitionPair } from "../src/map/repetition-rank";
import { RULE_HOTELS, ruleTrace, type RawDay } from "../src/map/rule-trace";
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
  days: RawDay[];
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

const tracesOf = (vehicle: VehicleDays, hotels: Hotel[]): DayTrace[] =>
  vehicle.days
    .filter((day) => day.route.length > 1)
    .map((day) => ruleTrace(day, hotels))
    .sort((a, b) => a.day.localeCompare(b.day));

const sleepsOf = (traces: DayTrace[], hotels: Hotel[]) => usualBeds(summarizeDays(traces, hotels).flatMap((day) => (day.bed ? [day.bed] : [])));

/** Onde o veículo costuma dormir, pelo mesmo histórico do ranking: "Comparar dias" precisa dele para chegar ao mesmo resultado. */
export async function vehicleSleeps(imei: string): Promise<Place[]> {
  const vehicle = (await loadVehicleDays(HISTORY_DAYS, imei))?.vehicles[0];
  return vehicle ? sleepsOf(tracesOf(vehicle, RULE_HOTELS), RULE_HOTELS).map(rounded) : [];
}

/** Onde a jornada começou ou terminou, em palavras. */
function namePlace(place: Place | null, hotels: Hotel[]): PairDay["start"] {
  const base = place && nearestBase(place.latitude, place.longitude);
  if (base) return { label: `Base ${base.name}`, base: true };
  const hotel = place && nearestHotel(place.latitude, place.longitude, hotels)?.hotel.name;
  return { label: hotel ? (/^hotel/i.test(hotel) ? hotel : `Hotel ${hotel}`) : (placeName(place) ?? UNNAMED), base: false };
}

function pairDay({ route, workday }: DayTrace, stay: Visit, minutes: number, hotels: Hotel[]): PairDay {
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

export function rankRepetition(vehicles: VehicleDays[], hotels: Hotel[]): RepetitionRow[] {
  const rows: RepetitionRow[] = [];
  for (const vehicle of vehicles) {
    const traces = tracesOf(vehicle, hotels);
    if (traces.length < 2) continue;
    const sleeps = sleepsOf(traces, hotels);
    const pairs = traces.slice(1).flatMap((trace, index): RepetitionPair[] => {
      const proof = baseReturn(traces[index], trace, sleeps);
      if (!proof) return [];
      const { site, base, leftAt, baseAt, backAt, kmBack, kmOut, minutes, stays } = proof;
      const [back, out] = [Number(kmBack.toFixed(1)), Number(kmOut.toFixed(1))];
      return [{
        from: traces[index].day,
        to: trace.day,
        shuttleKm: Number((back + out).toFixed(1)),
        kmBack: back,
        kmOut: out,
        base: { ...rounded(base), label: `Base ${base.name}` },
        site: { ...rounded(site), label: placeName(site) ?? UNNAMED },
        leftAt,
        baseAt,
        backAt,
        days: [pairDay(traces[index], stays[0], minutes[0], hotels), pairDay(trace, stays[1], minutes[1], hotels)]
      }];
    });
    if (!pairs.length) continue;
    rows.push({ id: vehicle.id, plate: vehicle.plate, name: vehicle.name, days: traces.length, pairs });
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
    cache = { key, at: now, value: { days: loaded.days, rows: rankRepetition(loaded.vehicles, RULE_HOTELS) } };
  }
  const days = cache.value.days.slice(-count);
  return { days, rows: inPeriod(cache.value.rows, days) };
}
