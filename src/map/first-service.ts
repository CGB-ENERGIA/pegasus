import type { StopPoint } from "../types";
import { historyDuration } from "./day-history";
import { isWork } from "./day-trace";
import { distanceMeters } from "./fuel";
import type { AnalyticsEventRow, StopInsightRow } from "./insights";
import { SILENT_MIN, type SilentSpan } from "./silence";
import { durationText, tripTime } from "./trip-time";
import type { Workday } from "./workday";

/**
 * Quanto a equipe leva da saída até a primeira parada de serviço. O percurso resumido do histórico perde km da manhã,
 * então a distância é em linha reta e o tempo de estrada é o que a nossa frota costuma levar nela.
 */
export type FirstServiceEvent = AnalyticsEventRow & { kind: "first"; straightKm: number; roadMinutes: number };

const MIN = 60_000;
/** Saída de madrugada é chamado de plantão, e depois do meio-dia é outro turno. */
const LEAVES_FROM = 5 * 60 * MIN;
const LEAVES_UNTIL = 12 * 60 * MIN;
/** Num período longo, com menos dias que isto não dá para dizer o que é típico da equipe. */
const ENOUGH_DAYS = 3;
const LONG_PERIOD = 5;

const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const kmText = (km: number) => `${km.toLocaleString("pt-BR", { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;
const beyondOf = (event: Pick<FirstServiceEvent, "durationMinutes" | "roadMinutes">) => event.durationMinutes - event.roadMinutes;
const firsts = (row: Pick<StopInsightRow, "events">) => row.events.filter((event): event is FirstServiceEvent => event.kind === "first" && event.roadMinutes !== undefined);

/** Um dia de um carro. `stops`: já com jornada, posto, hotel, base e oficina marcados. null = não há como medir. */
export function firstServiceEvent(day: string, workday: Workday | null, stops: readonly StopPoint[], silences: readonly SilentSpan[] = []): FirstServiceEvent | null {
  // Turno que veio da noite, ou carro que já apareceu no caminho: não se sabe a hora em que ele saiu.
  if (!workday || workday.carried || workday.arrived) return null;
  const parked = stops.filter((stop) => stop.kind === "stop").sort((a, b) => a.timestamp - b.timestamp);
  const first = parked.find((stop) => stop.timestamp >= workday.start && isWork(stop));
  // O último descanso antes do serviço: quem rodou na virada da noite e dormiu depois sai de lá, não da meia-noite.
  const from = first && parked.filter((stop) => stop.rest && stop.timestamp < first.timestamp).at(-1);
  if (!from) return null;
  const leftAt = Math.max(workday.start, from.timestamp + from.durationMinutes * MIN);
  // Sem sinal no caminho, a equipe pode já ter trabalhado: não dá para dizer que demorou.
  if (silences.some(([start, end]) => Math.min(end, first!.timestamp) - Math.max(start, leftAt) >= SILENT_MIN * MIN)) return null;
  const clock = leftAt - Date.parse(`${day}T00:00:00-03:00`);
  if (clock < LEAVES_FROM || clock >= LEAVES_UNTIL) return null;
  const meters = distanceMeters(from.latitude, from.longitude, first.latitude, first.longitude);
  return {
    day,
    placeName: `Primeiro serviço a ${kmText(meters / 1000)}`,
    arrivedAt: leftAt,
    departedAt: first.timestamp,
    durationMinutes: Math.max(0, Math.round((first.timestamp - leftAt) / MIN)),
    kind: "first",
    straightKm: meters / 1000,
    roadMinutes: Math.round(tripTime([meters])!.typical)
  };
}

/** Uma linha por carro, com o dia típico dele. No topo, quem mais passa do tempo de estrada, e não quem vai mais longe. */
export function firstServiceRows(teams: ReadonlyArray<{ vehicle: { id: string; plate: string; name: string }; events: readonly FirstServiceEvent[] }>, dayCount: number): StopInsightRow[] {
  const few = (row: StopInsightRow) => Number(dayCount >= LONG_PERIOD && row.events.length < ENOUGH_DAYS);
  return teams
    .filter((team) => team.events.length)
    .map(({ vehicle, events }): StopInsightRow => {
      const minutes = median(events.map((event) => event.durationMinutes));
      return {
        vehicleId: vehicle.id,
        plate: vehicle.plate,
        name: vehicle.name,
        placeName: `a ${kmText(median(events.map((event) => event.straightKm)))}, ${durationText(median(events.map((event) => event.roadMinutes)))} de estrada`,
        durationMinutes: Math.max(...events.map((event) => event.durationMinutes)),
        totalMinutes: minutes,
        stopCount: events.length,
        timestamp: Math.max(...events.map((event) => event.arrivedAt)),
        days: events.length,
        metricLabel: historyDuration(minutes),
        sortValue: median(events.map(beyondOf)),
        events: [...events].sort((a, b) => b.arrivedAt - a.arrivedAt)
      };
    })
    .sort((a, b) => few(a) - few(b) || b.sortValue! - a.sortValue! || a.plate.localeCompare(b.plate));
}

/** O valor típico de todas as saídas do recorte; null sem nenhuma. */
export function typicalFirstService(rows: ReadonlyArray<Pick<StopInsightRow, "events">>): number | null {
  const events = rows.flatMap(firsts);
  return events.length ? median(events.map((event) => event.durationMinutes)) : null;
}

export interface FirstServiceBase {
  base: string;
  minutes: number;
  /** Quanto disso passa do tempo de estrada. */
  beyond: number;
  /** Saídas que entraram na conta. */
  days: number;
}

export function firstServiceBases<R extends Pick<StopInsightRow, "plate" | "events">>(rows: readonly R[], baseOf: (row: R) => string): FirstServiceBase[] {
  const bases = new Map<string, FirstServiceEvent[]>();
  for (const row of rows) {
    const base = baseOf(row);
    if (base) bases.set(base, [...(bases.get(base) ?? []), ...firsts(row)]);
  }
  return [...bases]
    .filter(([, events]) => events.length)
    .map(([base, events]) => ({ base, minutes: median(events.map((event) => event.durationMinutes)), beyond: median(events.map(beyondOf)), days: events.length }))
    .sort((a, b) => b.beyond - a.beyond || a.base.localeCompare(b.base));
}
