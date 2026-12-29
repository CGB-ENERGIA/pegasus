import type { Vehicle } from "../src/types";
import { isPlate, plateKey, type ChecklistDay, type ChecklistMark } from "../src/map/checklist";
import { isFieldVehicle } from "../src/map/team-groups";

/** Checklists dos últimos dias: uma linha por carro, com cada dia em que ele rodou. */
export interface ChecklistRow {
  plate: string;
  prefix: string;
  supervisor: string;
  base: string;
  type: string;
  /** Equipe operacional; administração, frota, transporte e reserva ficam de fora por padrão. */
  field: boolean;
  /** Só os dias em que o carro rodou. `mark` nula: não fez nem justificou. */
  cells: Record<string, { km: number; mark: ChecklistMark | null }>;
}

export interface ChecklistPeriod {
  /** Do mais antigo ao mais novo; o último pode ser hoje. */
  days: string[];
  today: string;
  /** Dias em que o sistema de checklist não respondeu: ninguém é cobrado por eles. */
  failed: string[];
  /** Carros que rodaram e não têm placa válida no rastreador: não há como achar o checklist deles. */
  unknown: string[];
  generatedAt: number;
  rows: ChecklistRow[];
}

export interface ChecklistPeriodSources {
  days: () => Promise<string[]>;
  history: (day: string) => Promise<Vehicle[]>;
  /** null quando não há painel ao vivo. */
  live: () => Promise<Vehicle[] | null>;
  checklists: (day: string) => Promise<ChecklistDay>;
}

/** Menos que isto é manobra no pátio ou o GPS oscilando. */
const RAN_KM = 1;

export const vehicleIdentity = (vehicle: Vehicle) => ({
  prefix: vehicle.team?.prefix || vehicle.name.split(" · ")[1] || vehicle.name,
  supervisor: vehicle.team?.supervisor ?? "",
  base: (vehicle.team?.base ?? "").trim().toUpperCase(),
  type: vehicle.vehicleType ?? "",
  field: isFieldVehicle(vehicle)
});

export async function checklistPeriod(count: number, sources: ChecklistPeriodSources, now = Date.now()): Promise<ChecklistPeriod> {
  const today = new Date(now - 3 * 3600_000).toISOString().slice(0, 10);
  const closed = (await sources.days()).filter((day) => day < today).slice(-count);
  const read = async (day: string, vehicles: Promise<Vehicle[] | null>) => {
    const [fleet, checklists] = await Promise.all([vehicles, sources.checklists(day).catch(() => null)]);
    return { day, fleet, checklists };
  };
  const all = await Promise.all([...closed.map((day) => read(day, sources.history(day))), read(today, sources.live().catch(() => null))]);

  const rows = new Map<string, ChecklistRow>();
  const unknown = new Set<string>();
  for (const { day, fleet, checklists } of all) {
    if (!fleet || !checklists) continue;
    for (const vehicle of fleet) {
      const plate = plateKey(vehicle.plate);
      if (!(vehicle.distanceTodayKm >= RAN_KM)) continue;
      if (!isPlate(plate)) {
        unknown.add(vehicle.name);
        continue;
      }
      const mark = checklists.plates[plate] ?? null;
      rows.set(plate, {
        // O cadastro do dia mais novo vale para a linha inteira.
        plate,
        ...vehicleIdentity(vehicle),
        cells: { ...rows.get(plate)?.cells, [day]: { km: vehicle.distanceTodayKm, mark: mark && mark.status !== "justified" ? { ...mark, operator: "" } : mark } }
      });
    }
  }
  return {
    days: all.filter(({ fleet, checklists }) => fleet && checklists).map(({ day }) => day),
    today,
    failed: all.filter(({ fleet, checklists }) => fleet && !checklists).map(({ day }) => day),
    unknown: [...unknown],
    generatedAt: now,
    rows: [...rows.values()]
  };
}
