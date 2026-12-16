/**
 * Grupos do painel "Equipes e veículos". Os quatro primeiros são as equipes operacionais; os cinco
 * seguintes são o apoio (cada processo da planilha de frota tem o seu grupo); OUTROS reúne o resto.
 */
export const GROUP_ORDER = [
  "GOMAN",
  "GERE",
  "GSTC",
  "SPOT",
  "LEVANTADOR",
  "PODA",
  "LINHA VIVA",
  "QUALIDADE",
  "SESMT",
  "ADM",
  "FROTA",
  "TRANSPORTE",
  "PLA",
  "OUTROS"
] as const;
export type GroupId = (typeof GROUP_ORDER)[number];

/** Nomes da planilha de frota que caem em outro grupo: CONSTRUÇÃO é o mesmo grupo que GOMAN; "SPOT - CONSTRUÇÃO" é SPOT. */
const PROCESS_ALIASES: Record<string, GroupId> = { "SPOT - CONSTRUÇÃO": "SPOT", CONSTRUÇÃO: "GOMAN" };

export interface VehicleGroup<T> {
  id: GroupId;
  vehicles: T[];
}

type WithTeam = { team?: { processo: string }; sector?: string };

const KNOWN: ReadonlySet<string> = new Set(GROUP_ORDER.filter((id) => id !== "OUTROS"));

/** Distribui os veículos por processo. Sem equipe ou com processo desconhecido vai para OUTROS. */
export function groupByProcess<T extends WithTeam>(vehicles: T[]): Array<VehicleGroup<T>> {
  const groups = new Map<GroupId, T[]>(GROUP_ORDER.map((id) => [id, []]));
  for (const vehicle of vehicles) {
    const processo = vehicle.team?.processo?.trim().toUpperCase() ?? "";
    // Setor ADM da frota manda sobre o processo: são veículos administrativos, não de operação.
    const id: GroupId =
      (vehicle.sector ?? "").trim().toUpperCase() === "ADM"
        ? "ADM"
        : PROCESS_ALIASES[processo] ?? (KNOWN.has(processo) ? (processo as GroupId) : "OUTROS");
    groups.get(id)!.push(vehicle);
  }
  return GROUP_ORDER.map((id) => ({ id, vehicles: groups.get(id)! }));
}

/** Nome de cada base (código da planilha de equipes e da frota). */
export const BASE_LABELS: Record<string, string> = {
  BCB: "Bacabal",
  STI: "Santa Inês",
  ITM: "Itapecuru Mirim",
  PDS: "Pedreiras",
  PDT: "Presidente Dutra",
  BDC: "Barra do Corda",
  TODAS: "Todas as bases"
};
const BASE_ORDER = ["BCB", "STI", "ITM", "PDS", "PDT", "BDC"];

export interface BaseGroup<T> {
  code: string;
  label: string;
  vehicles: T[];
}

type WithBase = { team?: { base?: string } };

/**
 * Subgrupos por base dentro de um processo. Ordem: as seis bases conhecidas, outras bases (pelo código),
 * "Todas as bases" e, por último, "Sem base". Grupos vazios não aparecem.
 */
export function groupByBase<T extends WithBase>(vehicles: T[]): Array<BaseGroup<T>> {
  const byCode = new Map<string, T[]>();
  for (const vehicle of vehicles) {
    const code = (vehicle.team?.base ?? "").trim().toUpperCase();
    byCode.set(code, [...(byCode.get(code) ?? []), vehicle]);
  }
  const known = BASE_ORDER.filter((code) => byCode.has(code));
  const others = [...byCode.keys()].filter((code) => code && code !== "TODAS" && !BASE_ORDER.includes(code)).sort();
  const order = [...known, ...others, ...(byCode.has("TODAS") ? ["TODAS"] : []), ...(byCode.has("") ? [""] : [])];
  return order.map((code) => ({
    code,
    label: code === "" ? "Sem base" : BASE_LABELS[code] ?? code,
    vehicles: byCode.get(code)!
  }));
}

/** Veículos que rodaram no dia e os que não rodaram, na mesma ordem da lista. */
export function splitByRunning<T>(vehicles: T[], isRunning: (vehicle: T) => boolean): { running: T[]; idle: T[] } {
  const running: T[] = [];
  const idle: T[] = [];
  for (const vehicle of vehicles) (isRunning(vehicle) ? running : idle).push(vehicle);
  return { running, idle };
}
