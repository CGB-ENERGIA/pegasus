import { plateKey, type ChecklistDay } from "../src/map/checklist";
import { isRoutine, type ChecklistRepair, type ChecklistRepairs } from "../src/map/checklist-repairs";
import type { Vehicle } from "../src/types";
import { vehicleIdentity } from "./checklist-period";
import { mapPool } from "./pool";
import type { OrdersByPlate } from "./workshop";

/** Corretivas do período, com o que diziam os checklists enviados antes da entrada na oficina. */
export interface ChecklistRepairSources {
  days: () => Promise<string[]>;
  /** Cadastro mais novo dos carros. */
  fleet: () => Promise<Vehicle[]>;
  orders: () => Promise<OrdersByPlate>;
  checklists: (day: string) => Promise<ChecklistDay>;
  /** O defeito escrito no texto do checklist, se houver. */
  problem: (id: string) => Promise<string | null>;
}

/** Checklist mais antigo que isto não fala mais do defeito. */
const DAYS_BEFORE = 3;
/** Idas conferidas ao mesmo tempo: cada uma lê até 4 checklists no CGB Frota. */
const AT_ONCE = 4;
const DAY_MS = 86_400_000;
const dayOf = (at: number) => new Date(at - 3 * 3600_000).toISOString().slice(0, 10);
const before = (day: string, count: number) => new Date(Date.parse(`${day}T12:00:00Z`) - count * DAY_MS).toISOString().slice(0, 10);

export async function checklistRepairs(count: number, sources: ChecklistRepairSources, now = Date.now()): Promise<ChecklistRepairs> {
  const today = dayOf(now);
  const [days, fleet, orders] = await Promise.all([sources.days(), sources.fleet(), sources.orders()]);
  const since = days.filter((day) => day < today).slice(-count)[0] ?? today;
  const visits = [...orders].flatMap(([plate, list]) => list.filter((order) => order.kind === "corretiva" && !isRoutine(order.reason) && order.from <= now && dayOf(order.from) >= since).map((order) => ({ plate, order })));

  const wanted = new Set(visits.flatMap(({ order }) => Array.from({ length: DAYS_BEFORE + 1 }, (_, index) => before(dayOf(order.from), index))));
  const read = new Map(await Promise.all([...wanted].map(async (day) => [day, await sources.checklists(day).catch(() => null)] as const)));
  const cars = new Map(fleet.map((vehicle) => [plateKey(vehicle.plate), vehicleIdentity(vehicle)]));

  const results = await mapPool(visits, AT_ONCE, async ({ plate, order }): Promise<ChecklistRepair | "failed" | null> => {
    const window = Array.from({ length: DAYS_BEFORE + 1 }, (_, index) => before(dayOf(order.from), index));
    const sent = window
      .flatMap((day) => {
        const mark = read.get(day)?.plates[plate];
        return !mark || mark.status === "justified" ? [] : [{ id: mark.id, at: mark.at, nc: mark.nc }, ...(mark.earlier ?? [])].map((item) => ({ ...item, day }));
      })
      .filter((item) => item.at < order.from)
      .sort((a, b) => b.at - a.at);
    const repair = (warning: ChecklistRepair["warning"], { id, day, at }: (typeof sent)[number], text: string | null = null): ChecklistRepair => ({
      plate,
      ...(cars.get(plate) ?? { prefix: plate, supervisor: "", base: "", type: "", field: true }),
      os: order.os,
      from: order.from,
      reason: order.reason,
      warning,
      text,
      checklist: { id, day, at }
    });
    const flagged = sent.find((item) => item.nc > 0);
    if (flagged) return repair("flagged", flagged);
    // Faltando um dia ou um texto, não dá para dizer que ninguém avisou.
    if (window.some((day) => !read.get(day))) return "failed";
    if (!sent.length) return null;
    try {
      const texts = await Promise.all(sent.map((item) => sources.problem(item.id)));
      const index = texts.findIndex(Boolean);
      return index >= 0 ? repair("written", sent[index], texts[index]) : repair("silent", sent[0]);
    } catch {
      return "failed";
    }
  });
  return {
    repairs: results.filter((item): item is ChecklistRepair => item !== null && item !== "failed"),
    failed: results.filter((item) => item === "failed").length
  };
}
