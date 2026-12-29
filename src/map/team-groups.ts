/**
 * Grupos do painel "Equipes e veículos", na ordem da tela: GOMAN, GERE, GSTC, ADM, PLA, depois SPOT,
 * LEVANTADOR, FROTA, TRANSPORTE e OUTROS (estes três últimos ligados ao filtro "Filtros").
 */
export const GROUP_ORDER = [
  "GOMAN",
  "GERE",
  "GSTC",
  "ADM",
  "PLA",
  "SPOT",
  "LEVANTADOR",
  "FROTA",
  "TRANSPORTE",
  "RESERVA",
  "OUTROS"
] as const;
export type GroupId = (typeof GROUP_ORDER)[number];

/** Grupos que só aparecem quando marcados no filtro. */
export const OPTIONAL_GROUPS: ReadonlySet<GroupId> = new Set<GroupId>(["FROTA", "TRANSPORTE", "RESERVA", "OUTROS"]);

/** Subgrupos dentro de GOMAN, na ordem da tela. Construção, poda, linha viva e qualidade são processos de GOMAN. */
export const GOMAN_SUBGROUPS = ["GOMAN", "CONSTRUÇÃO", "CONSTRUÇÃO - SPOT", "LINHA VIVA", "PODA", "QUALIDADE"] as const;

export interface VehicleGroup<T> {
  id: GroupId;
  vehicles: T[];
}

type WithTeam = { team?: { processo: string }; sector?: string };

/** Processo da planilha (já em maiúsculas) → grupo. Os de construção etc. viram subgrupos de GOMAN. */
const PROCESS_TO_GROUP: Record<string, GroupId> = {
  GOMAN: "GOMAN",
  GERE: "GERE",
  GSTC: "GSTC",
  ADM: "ADM",
  SESMT: "ADM",
  PLA: "PLA",
  SPOT: "SPOT",
  LEVANTADOR: "LEVANTADOR",
  FROTA: "FROTA",
  TRANSPORTE: "TRANSPORTE",
  CONSTRUÇÃO: "GOMAN",
  "SPOT - CONSTRUÇÃO": "GOMAN",
  "LINHA VIVA": "GOMAN",
  PODA: "GOMAN",
  QUALIDADE: "GOMAN"
};

/** Grupo de um veículo. Setor ADM da frota manda sobre o processo; sem equipe ou processo conhecido, OUTROS. */
export function groupIdOf(vehicle: WithTeam): GroupId {
  const sector = (vehicle.sector ?? "").trim().toUpperCase();
  if (sector === "ADM") return "ADM";
  if (sector === "RESERVA") return "RESERVA";
  const processo = (vehicle.team?.processo ?? "").trim().toUpperCase();
  return PROCESS_TO_GROUP[processo] ?? "OUTROS";
}

/** Carros que não saem para serviço de campo. */
const NOT_FIELD: ReadonlySet<GroupId> = new Set<GroupId>(["ADM", "FROTA", "TRANSPORTE", "RESERVA"]);
/** Equipe operacional; sem cadastro, o carro conta como operacional para não sumir. */
export const isFieldVehicle = (vehicle: WithTeam) => !NOT_FIELD.has(groupIdOf(vehicle));

/** Distribui os veículos pelos grupos, na ordem da tela. */
export function groupByProcess<T extends WithTeam>(vehicles: T[]): Array<VehicleGroup<T>> {
  const groups = new Map<GroupId, T[]>(GROUP_ORDER.map((id) => [id, []]));
  for (const vehicle of vehicles) groups.get(groupIdOf(vehicle))!.push(vehicle);
  return GROUP_ORDER.map((id) => ({ id, vehicles: groups.get(id)! }));
}

/** Remove os grupos sem veículos: o painel não mostra grupo zerado. */
export function hideEmptyGroups<T>(groups: Array<VehicleGroup<T>>): Array<VehicleGroup<T>> {
  return groups.filter((group) => group.vehicles.length > 0);
}

/** Subgrupo dentro de GOMAN: o processo original do veículo ("SPOT - CONSTRUÇÃO" aparece como "CONSTRUÇÃO - SPOT"). */
const SUBGROUP_LABEL: Record<string, string> = { "SPOT - CONSTRUÇÃO": "CONSTRUÇÃO - SPOT" };

export function groupBySubProcess<T extends WithTeam>(vehicles: T[]): Array<{ code: string; label: string; vehicles: T[] }> {
  const byCode = new Map<string, T[]>();
  for (const vehicle of vehicles) {
    const processo = (vehicle.team?.processo ?? "").trim().toUpperCase();
    const code = processo === "SPOT - CONSTRUÇÃO" ? "CONSTRUÇÃO - SPOT" : processo || "GOMAN";
    byCode.set(code, [...(byCode.get(code) ?? []), vehicle]);
  }
  return GOMAN_SUBGROUPS.filter((code) => byCode.has(code)).map((code) => ({
    code,
    label: SUBGROUP_LABEL[code] ?? code,
    vehicles: byCode.get(code)!
  }));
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

/** Remove os grupos opcionais que não foram marcados no filtro. Os demais grupos seguem sempre. */
export function filterOptionalGroups<T extends WithTeam>(vehicles: T[], includedGroups: readonly string[]): T[] {
  return vehicles.filter((vehicle) => {
    const id = groupIdOf(vehicle);
    return !OPTIONAL_GROUPS.has(id) || includedGroups.includes(id);
  });
}

/** Ordena por prefixo da equipe (numérico e crescente). Veículo sem equipe vai para o fim. */
export function sortByPrefix<T extends { team?: { prefix?: string } }>(vehicles: T[]): T[] {
  const key = (vehicle: T) => vehicle.team?.prefix?.trim() || "￿";
  return [...vehicles].sort((a, b) => key(a).localeCompare(key(b), "pt-BR", { numeric: true }));
}

/** Equipe de tração/transporte "T": prefixo com T seguido de três dígitos (ex.: MA-BCB-T001M). */
export function isTat(prefix: string | undefined): boolean {
  return /-T\d{3}/.test(prefix ?? "");
}

/** Cargos administrativos da frota (técnicos, coordenadores, supervisores e gerentes): o veículo vai para ADM mesmo com setor operacional. */
export function isAdminRole(role: string | undefined): boolean {
  const normalized = (role ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
  return /^(TECNICO|COORDENADOR|SUPERVISOR|GERENTE)/.test(normalized);
}

/** Cargo RESERVA na frota: veículo reserva, mesmo com setor operacional. */
export function isReserveRole(role: string | undefined): boolean {
  return (role ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toUpperCase() === "RESERVA";
}
