import type { Coordinate, StopPoint, WorkshopOrder } from "../types";
import { sentence } from "./fleet-care";

/**
 * Oficina: as OS do CGB Frota dizem quando o carro ficou parado para manutenção. A OS não traz coordenada, então
 * quem liga as duas coisas é o horário: a parada que aconteceu com a OS aberta.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const dayStart = (day: string) => Date.parse(`${day}T00:00:00-03:00`);
const dayOf = (at: number) => new Date(at - 3 * HOUR).toISOString().slice(0, 10);

/** As OS que tocam o dia, da mais nova à mais antiga. */
export function ordersOfDay(orders: readonly WorkshopOrder[], day: string): WorkshopOrder[] {
  const start = dayStart(day);
  return orders.filter((order) => order.from < start + 24 * HOUR && (order.to === null || order.to > start)).sort((a, b) => b.from - a.from);
}

/** Rodar isto num dia inteiro com a OS aberta é serviço, não teste de oficina. */
const DRIVING_KM = 20;
/** Com a previsão de liberação já vencida, basta menos. */
const DRIVING_LATE_KM = 5;

/** As OS do dia, dizendo quais ficaram abertas com o carro já de volta ao serviço. `km`: o que ele rodou no dia. */
export function ordersForDay(orders: readonly WorkshopOrder[], day: string, km: number): WorkshopOrder[] {
  const start = dayStart(day);
  return ordersOfDay(orders, day).map((order) =>
    order.from < start && (order.to === null || order.to >= start + 24 * HOUR) && km >= (order.forecast !== null && order.forecast < start ? DRIVING_LATE_KM : DRIVING_KM) ? { ...order, driving: true } : order
  );
}

export const activeOrder = (orders: readonly WorkshopOrder[] | undefined, at: number): WorkshopOrder | null =>
  orders?.find((order) => !order.driving && order.from <= at && (order.to === null || order.to > at)) ?? null;

const overlap = (from: number, to: number, order: WorkshopOrder) => Math.min(to, order.to ?? Infinity) - Math.max(from, order.from);

/**
 * Marca as paradas que foram de oficina: as que passaram a maior parte do tempo com a OS aberta. Oficina vale mais que
 * base, posto ou hotel vizinho e que "fora da programação"; só não vale para quem está na própria obra, porque aí o
 * carro já voltou a trabalhar e a OS é que não foi encerrada. Rode por último, depois da jornada e da programação.
 */
export function annotateStopsWithWorkshop(stops: StopPoint[], orders: readonly WorkshopOrder[] | undefined, now: number): StopPoint[] {
  if (!orders?.length) return stops;
  return stops.map((stop) => {
    if (stop.kind !== "stop" || stop.anchor || !(stop.durationMinutes > 0) || stop.plan?.inside) return stop;
    const end = Math.min(stop.timestamp + stop.durationMinutes * MIN, Math.max(now, stop.timestamp + MIN));
    const order = orders.find((item) => !item.driving && overlap(stop.timestamp, end, item) >= (end - stop.timestamp) / 2);
    if (!order) return stop;
    const { plan: _plan, ...rest } = stop;
    return { ...rest, support: false, isFuelStop: false, isHotelStop: false, baseName: null, workshop: { ...order, base: stop.baseName ?? null } };
  });
}

/** Andando de verdade; menos que isto é manobra ou o GPS oscilando. */
const MOVING_KMH = 5;
/** Intervalo maior que este entre dois sinais é silêncio, não estrada. */
const MAX_GAP = 10 * MIN;

/**
 * Minutos da jornada na oficina: o tempo com a OS aberta, menos o que o carro andou e as paradas que são outra coisa
 * (almoço, descanso, obra). Só as paradas não bastam: na oficina o rastreador cala, e o silêncio viraria deslocamento.
 */
export function workshopMinutes(
  orders: readonly WorkshopOrder[] | undefined,
  workday: { start: number; end: number | null } | null,
  stops: readonly StopPoint[],
  route: readonly Coordinate[],
  now: number
): number {
  const marked = stops.filter((stop) => stop.workshop && !stop.rest && !stop.meal).reduce((sum, stop) => sum + stop.durationMinutes, 0);
  if (!orders?.length || !workday) return marked;
  let total = 0;
  for (const order of orders) {
    if (order.driving) continue;
    const from = Math.max(order.from, workday.start);
    const to = Math.min(order.to ?? Infinity, workday.end ?? now, now);
    if (to <= from) continue;
    const inside = (start: number, end: number) => Math.max(0, Math.min(end, to) - Math.max(start, from));
    let other = 0;
    for (const stop of stops) if (stop.kind === "stop" && !stop.anchor && !stop.workshop) other += inside(stop.timestamp, stop.timestamp + stop.durationMinutes * MIN);
    for (let index = 1; index < route.length; index += 1) {
      const [a, b] = [route[index - 1], route[index]];
      if (a.speed >= MOVING_KMH && b.timestamp - a.timestamp <= MAX_GAP) other += inside(a.timestamp, b.timestamp);
    }
    total += Math.max(0, to - from - other);
  }
  return Math.max(marked, Math.round(total / MIN));
}

const clock = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Fortaleza" });
const moment = (at: number, day: string) => (dayOf(at) === day ? clock.format(at) : `${dayOf(at).slice(8, 10)}/${dayOf(at).slice(5, 7)} às ${clock.format(at)}`);

/** "Corretiva · Revisão". */
export const workshopReason = (order: Pick<WorkshopOrder, "kind" | "reason">) =>
  [order.kind && sentence(order.kind.toLocaleUpperCase("pt-BR")), order.reason && sentence(order.reason)].filter(Boolean).join(" · ") || "Motivo não informado";

export function forecastText(order: WorkshopOrder, day: string, now: number): string | null {
  if (order.to !== null || order.forecast === null) return null;
  return `previsão ${moment(order.forecast, day)}${order.forecast < now ? ", já passou" : ""}`;
}

export interface WorkshopNotice {
  title: string;
  detail: string;
}

/** O que o cartão do carro diz da oficina no dia mostrado; null quando ele não esteve lá. */
export function workshopNotice(orders: readonly WorkshopOrder[] | undefined, day: string, now: number): WorkshopNotice | null {
  const [order] = ordersOfDay(orders ?? [], day);
  if (!order) return null;
  const today = dayOf(now) === day;
  if (order.driving) return { title: `OS aberta desde ${moment(order.from, day)}`, detail: `${workshopReason(order)} · mas o carro ${today ? "está rodando" : "rodou neste dia"}` };
  if (order.to === null && today) return { title: `Na oficina desde ${moment(order.from, day)}`, detail: [workshopReason(order), forecastText(order, day, now)].filter(Boolean).join(" · ") };
  const from = dayOf(order.from) === day ? clock.format(order.from) : null;
  const to = order.to !== null && dayOf(order.to) === day ? clock.format(order.to) : null;
  const title = from && to ? `Oficina das ${from} às ${to}` : from ? `Oficina a partir das ${from}` : to ? `Oficina até as ${to}` : "Oficina o dia todo";
  return { title, detail: workshopReason(order) };
}

const SHIFT_FROM = 7 * HOUR;
const SHIFT_UNTIL = 17 * HOUR;
/** Menos que isto não impede de ir à obra no mesmo dia. */
const KEEPS_FROM_WORK = 3 * HOUR;

/** A OS que explica a equipe não ter ido à obra: tomou 3 horas ou mais do expediente, ou ainda está aberta hoje. */
export function orderKeepingFromWork(orders: readonly WorkshopOrder[] | undefined, day: string, now: number): WorkshopOrder | null {
  const start = dayStart(day);
  const today = dayOf(now) === day;
  return (
    ordersOfDay(orders ?? [], day).find((order) => !order.driving && ((today && order.to === null && order.from <= now) || overlap(start + SHIFT_FROM, Math.min(start + SHIFT_UNTIL, now), order) >= KEEPS_FROM_WORK)) ?? null
  );
}
