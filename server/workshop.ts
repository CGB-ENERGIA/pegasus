import type { DashboardData, WorkshopOrder } from "../src/types";
import { plateKey } from "../src/map/checklist";
import { activeOrder, annotateStopsWithWorkshop, ordersForDay } from "../src/map/workshop";
import { createFleetReader, type Fetcher, type FleetSettings } from "./fleet-reader";

/**
 * Mapa de oficina do CGB Frota, lido por uma função só de leitura no Supabase dele (`pegasus_oficina`), com o mesmo
 * token dos checklists. Sem ela, ou fora do ar, o painel segue como se não houvesse oficina: nada aqui derruba a tela.
 */
export type OrdersByPlate = ReadonlyMap<string, WorkshopOrder[]>;

const CACHE_MS = 2 * 60_000;
/** O painel espera por esta leitura: é melhor abrir sem oficina do que demorar. */
const TIMEOUT_MS = 6_000;
const DAY_MS = 86_400_000;
/** O histórico do Pegasus tem 28 dias. */
const DAYS_BACK = 35;

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const time = (value: unknown) => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null);

export function parseOrders(payload: unknown): Map<string, WorkshopOrder[]> {
  const orders = new Map<string, WorkshopOrder[]>();
  for (const raw of Array.isArray(payload) ? (payload as unknown[]) : []) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const plate = plateKey(text(row.placa));
    const from = time(row.entrada);
    if (!plate || from === null) continue;
    orders.set(plate, [
      ...(orders.get(plate) ?? []),
      {
        os: text(row.os),
        kind: row.tipo === "corrective" ? "corretiva" : row.tipo === "preventive" ? "preventiva" : null,
        reason: text(row.motivo),
        from,
        to: time(row.saida),
        forecast: time(row.previsao),
        place: text(row.local),
        status: text(row.situacao)
      }
    ]);
  }
  return orders;
}

export function createWorkshopSource(settings?: () => FleetSettings, fetcher?: Fetcher, now?: () => number) {
  const day = (at: number) => new Date(at - 3 * 3600_000).toISOString().slice(0, 10);
  const read = createFleetReader(
    { fn: "pegasus_oficina", args: (at) => ({ p_de: day(at - DAYS_BACK * DAY_MS), p_ate: day(at) }), parse: parseOrders, cacheMs: CACHE_MS, timeoutMs: TIMEOUT_MS },
    settings,
    fetcher,
    now
  );
  return {
    /** As OS dos últimos dias, por placa. Uma leitura só serve a todos. */
    orders: async (): Promise<OrdersByPlate> => (await read()) ?? new Map()
  };
}

export const workshopSource = createWorkshopSource();

/** Põe em cada carro as OS que tocam o dia do painel. */
export function attachWorkshop(dashboard: DashboardData, orders: OrdersByPlate, now = Date.now()): DashboardData {
  if (!orders.size) return dashboard;
  const day = dashboard.selectedDay ?? new Date(now - 3 * 3600_000).toISOString().slice(0, 10);
  return {
    ...dashboard,
    vehicles: dashboard.vehicles.map((vehicle) => {
      const own = ordersForDay(orders.get(plateKey(vehicle.plate)) ?? [], day, vehicle.distanceTodayKm);
      return own.length ? { ...vehicle, workshop: own } : vehicle;
    })
  };
}

/** Tira os alertas de quem estava parado, ou sem sinal, porque estava na oficina. */
export function dropWorkshopAlerts(dashboard: DashboardData, now = Date.now()): DashboardData {
  const inside = new Map(dashboard.vehicles.filter((vehicle) => vehicle.workshop?.length).map((vehicle) => [vehicle.id, vehicle]));
  if (!inside.size) return dashboard;
  return {
    ...dashboard,
    alerts: dashboard.alerts.filter((alert) => {
      const vehicle = inside.get(alert.vehicleId);
      if (!vehicle || !/^(Parada|Veículo sem comunicação)/.test(alert.title)) return true;
      const stop = alert.id.startsWith("stop-") ? vehicle.stops.find((item) => item.kind === "stop" && alert.id.endsWith(`-${item.timestamp}`)) : undefined;
      return stop ? !annotateStopsWithWorkshop([stop], vehicle.workshop, now)[0].workshop : !activeOrder(vehicle.workshop, now);
    })
  };
}
