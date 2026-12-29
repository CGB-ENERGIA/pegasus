import type { DashboardData, Vehicle, VehicleTeam } from "../src/types";
import { plateKey } from "./fleet";
import { store as defaultStore, type Store } from "./storage";

/**
 * Edições feitas na página "Controle de equipes", por placa. Valem por cima do cadastro de equipes
 * e da frota, e continuam valendo quando as planilhas são reenviadas.
 */
export const FIELDS = ["prefixo", "responsavel", "supervisor", "coordenador", "gerencia", "base", "processo", "setor", "tipo"] as const;
export type Field = (typeof FIELDS)[number];
export type FieldValues = Record<Field, string>;
export type Overrides = Record<string, Partial<FieldValues>>;
export type Changes = Partial<Record<Field, string | null>>;

export interface ControlRow {
  plate: string;
  /** O que o painel mostra hoje. */
  values: FieldValues;
  /** O que viria das planilhas, sem as edições. */
  original: FieldValues;
  edited: Field[];
  /** Último sinal do rastreador; null quando o carro não tem rastreador ligado. */
  lastSeen: number | null;
}

const KEY = "teams/ajustes.json";
const CACHE_MS = 5_000;
const MAX_LENGTH = 120;

let cache: { overrides: Overrides; checkedAt: number } | null = null;
let reading: Promise<Overrides> | null = null;

async function read(store: Store): Promise<Overrides> {
  const bytes = await store.getBytes(KEY);
  if (!bytes) return {};
  // Arquivo ilegível é erro, e não "sem edições": gravar por cima apagaria tudo.
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { overrides?: Overrides };
  return parsed.overrides ?? {};
}

export async function loadOverrides(deps: { store?: Store; fresh?: boolean } = {}): Promise<Overrides> {
  if (deps.store || deps.fresh) return read(deps.store ?? defaultStore);
  if (!cache || Date.now() - cache.checkedAt > CACHE_MS) {
    const before = cache;
    // Vários painéis pedidos juntos dividem a mesma leitura; uma edição gravada nesse meio tempo vale mais que ela.
    reading ??= read(defaultStore).finally(() => {
      reading = null;
    });
    const overrides = await reading;
    if (cache === before) cache = { overrides, checkedAt: Date.now() };
  }
  return cache!.overrides;
}

function valuesOf(vehicle: Vehicle): FieldValues {
  const team = vehicle.team;
  return {
    prefixo: team?.prefix ?? "",
    responsavel: team?.responsavel ?? "",
    supervisor: team?.supervisor ?? "",
    coordenador: team?.coordenador ?? "",
    gerencia: team?.gerencia ?? "",
    base: team?.base ?? "",
    processo: team?.processo ?? "",
    setor: vehicle.sector ?? "",
    tipo: vehicle.vehicleType ?? ""
  };
}

function applyTo(vehicle: Vehicle, edit: Partial<FieldValues>): Vehicle {
  const current: VehicleTeam = vehicle.team ?? {
    prefix: "", name: "", responsavel: "", supervisor: "", coordenador: "", gerencia: "", base: "", processo: ""
  };
  const { prefixo, setor, tipo, ...teamFields } = edit;
  const team: VehicleTeam = {
    ...current,
    ...teamFields,
    ...(prefixo !== undefined ? { prefix: prefixo, name: current.name === current.prefix ? prefixo : current.name } : {})
  };
  return {
    ...vehicle,
    team,
    ...(setor !== undefined ? { sector: setor } : {}),
    ...(tipo !== undefined ? { vehicleType: tipo } : {})
  };
}

export function applyOverrides(dashboard: DashboardData, overrides: Overrides): DashboardData {
  if (!Object.keys(overrides).length) return dashboard;
  return {
    ...dashboard,
    vehicles: dashboard.vehicles.map((vehicle) => {
      const edit = overrides[plateKey(vehicle.plate ?? "")];
      return edit ? applyTo(vehicle, edit) : vehicle;
    })
  };
}

/** O painel com as edições aplicadas. Falha ao ler as edições não derruba o painel. */
export async function withOverrides(dashboard: DashboardData): Promise<DashboardData> {
  try {
    return applyOverrides(dashboard, await loadOverrides());
  } catch {
    return dashboard;
  }
}

/** Uma linha por placa, a partir do painel sem as edições. */
export function buildRows(dashboard: DashboardData, overrides: Overrides): ControlRow[] {
  const rows = new Map<string, ControlRow>();
  for (const vehicle of dashboard.vehicles) {
    const plate = plateKey(vehicle.plate ?? "");
    if (!/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(plate) || rows.has(plate)) continue;
    const original = valuesOf(vehicle);
    const edit = overrides[plate] ?? {};
    rows.set(plate, {
      plate,
      values: { ...original, ...edit },
      original,
      edited: FIELDS.filter((field) => edit[field] !== undefined),
      lastSeen: vehicle.lastUpdate || null
    });
  }
  return [...rows.values()].sort((a, b) => (a.values.prefixo || "\uffff").localeCompare(b.values.prefixo || "\uffff", "pt-BR", { numeric: true }));
}

/** Grava os campos enviados de uma placa. `null` desfaz o campo (volta a valer a planilha). */
export const saveChanges = (rawPlate: string, changes: Changes, deps: { store?: Store } = {}) => saveManyChanges([rawPlate], changes, deps);

/** O mesmo em várias placas, numa gravação só: ou vale para todas, ou para nenhuma. */
export async function saveManyChanges(rawPlates: readonly string[], changes: Changes, deps: { store?: Store } = {}): Promise<Overrides> {
  const plates = [...new Set(rawPlates.map(plateKey))];
  if (!plates.length || plates.includes("")) throw new Error("Informe a placa do veículo.");
  for (const [field, value] of Object.entries(changes)) {
    if (!(FIELDS as readonly string[]).includes(field)) throw new Error(`Campo desconhecido: ${field}.`);
    if (value !== null && typeof value !== "string") throw new Error(`Valor inválido em ${field}.`);
    if (typeof value === "string" && value.length > MAX_LENGTH) throw new Error(`O campo ${field} passa de ${MAX_LENGTH} caracteres.`);
  }
  const store = deps.store ?? defaultStore;
  const overrides = await read(store);
  for (const plate of plates) {
    const next: Partial<FieldValues> = { ...overrides[plate] };
    for (const [field, value] of Object.entries(changes) as Array<[Field, string | null]>) {
      if (value === null) delete next[field];
      else next[field] = value.trim().toLocaleUpperCase("pt-BR");
    }
    if (Object.keys(next).length) overrides[plate] = next;
    else delete overrides[plate];
  }
  await store.putBytes(KEY, new TextEncoder().encode(JSON.stringify({ updatedAt: Date.now(), overrides })), "application/json");
  if (!deps.store) cache = { overrides, checkedAt: Date.now() };
  return overrides;
}
