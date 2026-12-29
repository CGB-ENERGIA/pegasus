import { plateKey } from "../src/map/checklist";
import { careOf, type CareSource } from "../src/map/fleet-care";
import { activeOrder } from "../src/map/workshop";
import type { DashboardData, OperationAlert } from "../src/types";
import { createFleetReader, type FleetSettings, type Fetcher } from "./fleet-reader";

/** Documentos e preventiva do CGB Frota, por uma função só de leitura (`pegasus_frota_situacao`). */
const list = (value: unknown): Array<Record<string, unknown>> => (Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object") : []);
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const day = (value: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(text(value)) ? text(value).slice(0, 10) : null);
const empty = (): CareSource => ({ documents: [], preventive: null, schedule: null, km: null });

export function parseCare(payload: unknown): Map<string, CareSource> {
  const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const plates = new Map<string, CareSource>();
  const each = (rows: unknown, add: (care: CareSource, row: Record<string, unknown>) => void) => {
    for (const row of list(rows)) {
      const plate = plateKey(text(row.placa));
      if (!plate) continue;
      if (!plates.has(plate)) plates.set(plate, empty());
      add(plates.get(plate)!, row);
    }
  };
  each(root.documentos, (care, row) => care.documents.push({ type: text(row.tipo), title: text(row.titulo), due: day(row.vencimento), created: text(row.criado) }));
  each(root.preventivas, (care, row) => {
    const [done, km, next] = [day(row.data), number(row.km), number(row.proxima)];
    if (done && km !== null && next !== null) care.preventive = { day: done, km, next };
  });
  each(root.agendamentos, (care, row) => (care.schedule = { type: text(row.tipo), day: day(row.data), base: text(row.base), reason: text(row.motivo) || null }));
  each(root.kms, (care, row) => {
    const value = number(row.km);
    if (value !== null) care.km = { value, day: day(row.data) };
  });
  return plates;
}

export function createCareSource(settings?: () => FleetSettings, fetcher?: Fetcher, now?: () => number) {
  const read = createFleetReader({ fn: "pegasus_frota_situacao", args: () => ({}), parse: parseCare, cacheMs: 10 * 60_000, timeoutMs: 15_000 }, settings, fetcher, now);
  return {
    /** null = o CGB Frota não respondeu: não dá para dizer nada do carro. */
    async of(plate: string): Promise<CareSource | null> {
      const plates = await read();
      return plates && (plates.get(plateKey(plate)) ?? empty());
    },
    /** Todos os carros, sem segurar quem pede além do prazo: a leitura segue sozinha e serve à próxima vez. */
    all(waitMs: number): Promise<Map<string, CareSource> | null> {
      return Promise.race([read(), new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs))]);
    }
  };
}

/** Sem checklist há mais tempo que isto, o carro pode estar parado: não há pressa. */
const RUNNING_DAYS = 7;
const DAY_MS = 86_400_000;

/** Preventiva vencida de quem continua rodando, sem agendamento e fora da oficina. Vale para agora, não para um dia do histórico. */
export function withPreventiveAlerts(dashboard: DashboardData, care: ReadonlyMap<string, CareSource> | null, now = Date.now()): DashboardData {
  if (!care) return dashboard;
  const today = new Date(now - 3 * 3600_000).toISOString().slice(0, 10);
  const since = new Date(now - 3 * 3600_000 - RUNNING_DAYS * DAY_MS).toISOString().slice(0, 10);
  const alerts = dashboard.vehicles.flatMap((vehicle): OperationAlert[] => {
    const source = care.get(plateKey(vehicle.plate));
    if (!source || activeOrder(vehicle.workshop, now)) return [];
    const { state, remaining, next, current, currentDay, lastDay, placeholder } = careOf(source, today).preventive;
    if (state !== "overdue" || placeholder || !currentDay || currentDay < since) return [];
    const over = -remaining!;
    return [{
      id: `preventive-${vehicle.id}-${next}`,
      vehicleId: vehicle.id,
      severity: "warning",
      title: "Preventiva vencida",
      detail: `Passou ${over.toLocaleString("pt-BR")} km`,
      // A data da última preventiva não muda até fazerem outra: é o que mantém o "visto".
      occurredAt: Date.parse(`${lastDay}T12:00:00-03:00`),
      action: "Agendar",
      preventive: { over, next: next!, current: current! }
    }];
  });
  return alerts.length ? { ...dashboard, alerts: [...dashboard.alerts, ...alerts] } : dashboard;
}

export const careSource = createCareSource();
