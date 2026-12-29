import { plateKey } from "../src/map/checklist";
import type { CareSource } from "../src/map/fleet-care";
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
    }
  };
}

export const careSource = createCareSource();
