import { isDayOff } from "../src/map/si-rule";
import { normalizeKey } from "./keys";
import { isActiveStatus, matchVehicles, readDayPlan, type SgpoProgramacao } from "./sgpo";

/** Equipe que o SGPO programa e nenhum carro do cadastro tem: a obra dela não aparece ligada a ninguém. */
export interface PlannedWithoutVehicle {
  prefix: string;
  /** Dias com programação. */
  days: number;
  last: string;
  cities: string[];
  /** Equipe do cadastro com o mesmo prefixo, quando no SGPO ele vem com alguma sobra ("1 MA-ITM-V001M"). */
  similar: { prefix: string; plate: string } | null;
}

interface PlanVehicle {
  id: string;
  name: string;
  plate: string;
  prefix: string | null;
}

export function plannedWithoutVehicle(items: readonly SgpoProgramacao[], vehicles: readonly PlanVehicle[]): PlannedWithoutVehicle[] {
  const active = items.filter((item) => isActiveStatus(item.status) && item.reprogramadaParaId === null && !isDayOff(item.nota));
  const prefixes = [...new Set(active.map((item) => item.equipe))];
  const matched = matchVehicles(prefixes, [...vehicles]);
  const registered = new Map(vehicles.filter((vehicle) => vehicle.prefix).map((vehicle) => [normalizeKey(vehicle.prefix!), vehicle]));

  return prefixes
    .filter((prefix) => !matched.has(prefix) && !registered.has(normalizeKey(prefix)))
    .map((prefix) => {
      const own = active.filter((item) => item.equipe === prefix);
      const days = [...new Set(own.map((item) => item.data))].sort();
      const inside = /MA-?[A-Z]{3}-?[A-Z]\d{3}[A-Z]?/i.exec(prefix)?.[0];
      const similar = inside ? registered.get(normalizeKey(inside)) : undefined;
      return {
        prefix,
        days: days.length,
        last: days[days.length - 1],
        cities: [...new Set(own.map((item) => item.municipio).filter((city): city is string => Boolean(city)))].sort(),
        similar: similar ? { prefix: similar.prefix!, plate: similar.plate } : null
      };
    })
    .sort((a, b) => b.days - a.days || a.prefix.localeCompare(b.prefix));
}

const DAY_MS = 86_400_000;
const DAYS_BACK = 13;

/** Das programações dos últimos 14 dias, contando hoje. */
export async function loadPlannedWithoutVehicle(vehicles: readonly PlanVehicle[], now = Date.now()): Promise<PlannedWithoutVehicle[]> {
  const today = now - 3 * 3600_000;
  const days = Array.from({ length: DAYS_BACK + 1 }, (_, back) => new Date(today - back * DAY_MS).toISOString().slice(0, 10));
  const plans = await Promise.all(days.map((day) => readDayPlan(day)));
  return plannedWithoutVehicle(plans.flatMap((plan) => plan.items), vehicles);
}
