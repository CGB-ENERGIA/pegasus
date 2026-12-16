/** Grupos do painel "Equipes e veículos": os processos conhecidos e o resto (OUTROS). */
export const GROUP_ORDER = ["GOMAN", "GERE", "GSTC", "SPOT", "OUTROS"] as const;
export type GroupId = (typeof GROUP_ORDER)[number];

export interface VehicleGroup<T> {
  id: GroupId;
  vehicles: T[];
}

type WithTeam = { team?: { processo: string } };

const KNOWN: ReadonlySet<string> = new Set(GROUP_ORDER.filter((id) => id !== "OUTROS"));

/** Distribui os veículos por processo. Sem equipe ou com processo fora dos conhecidos vai para OUTROS. */
export function groupByProcess<T extends WithTeam>(vehicles: T[]): Array<VehicleGroup<T>> {
  const groups = new Map<GroupId, T[]>(GROUP_ORDER.map((id) => [id, []]));
  for (const vehicle of vehicles) {
    const processo = vehicle.team?.processo?.trim().toUpperCase() ?? "";
    const id: GroupId = KNOWN.has(processo) ? (processo as GroupId) : "OUTROS";
    groups.get(id)!.push(vehicle);
  }
  return GROUP_ORDER.map((id) => ({ id, vehicles: groups.get(id)! }));
}
