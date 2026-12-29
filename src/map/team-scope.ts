import { plateKey } from "./checklist";
import { filterBySelection, selectionPath, toggleSelection } from "./group-selection";
import type { StopInsightRow, StopInsights } from "./insights";
import { BASE_LABELS, groupByBase, groupByProcess, groupBySubProcess, hideEmptyGroups, type GroupId } from "./team-groups";
import { isMoto } from "./vehicle-type";

/**
 * Quais equipes a página de Alertas mostra: os mesmos grupos do painel "Equipes e veículos", com motos à parte.
 * No painel elas ficam escondidas; aqui contam, e misturá-las faria GERE ter mais carros do que lá.
 */
export interface TeamScope {
  /** Nós marcados (grupo, subgrupo do GOMAN ou base); vazio = todas. */
  groups: string[];
  base: string | null;
}
export const TEAM_SCOPE_KEY = "pegasus.alertsTeams";
export const ALL_TEAMS: TeamScope = { groups: [], base: null };

export interface ScopedVehicle {
  plate: string;
  sector?: string;
  vehicleType?: string;
  team?: { processo: string; base?: string };
}

export interface TeamNode {
  key: string;
  label: string;
  count: number;
  children: TeamNode[];
}

export const GROUP_TITLES: Record<GroupId | "MOTOS", string> = {
  GOMAN: "GOMAN", GERE: "GERE", GSTC: "GSTC", ADM: "ADM", PLA: "PLA", SPOT: "SPOT",
  LEVANTADOR: "Levantadores", FROTA: "Frota", TRANSPORTE: "Transporte", RESERVA: "Reservas", OUTROS: "Outros", MOTOS: "Motos"
};

const baseOf = (vehicle: ScopedVehicle) => (vehicle.team?.base ?? "").trim().toUpperCase();
export const scopePath = (vehicle: ScopedVehicle): string[] => (isMoto(vehicle) ? ["MOTOS", `MOTOS/${baseOf(vehicle)}`] : selectionPath(vehicle));

export const inScope = (vehicle: ScopedVehicle, { groups, base }: TeamScope) =>
  (!base || baseOf(vehicle) === base) && filterBySelection([vehicle], groups, scopePath).length > 0;

export const toggleTeam = (groups: readonly string[], key: string, vehicles: ScopedVehicle[]) => toggleSelection(groups, key, vehicles, scopePath);

/** Grupo → processo (só no GOMAN) → base, na ordem do painel de equipes. */
export function buildTeamNodes(vehicles: ScopedVehicle[]): TeamNode[] {
  const bases = (prefix: string, list: ScopedVehicle[]): TeamNode[] =>
    groupByBase(list).map(({ code, label, vehicles: own }) => ({ key: `${prefix}/${code}`, label, count: own.length, children: [] }));
  const motos = vehicles.filter(isMoto);
  const groups = hideEmptyGroups(groupByProcess(vehicles.filter((vehicle) => !isMoto(vehicle)))).map(({ id, vehicles: list }): TeamNode => ({
    key: id,
    label: GROUP_TITLES[id],
    count: list.length,
    children: id === "GOMAN" ? groupBySubProcess(list).map((sub) => ({ key: `GOMAN/${sub.code}`, label: sub.label, count: sub.vehicles.length, children: bases(`GOMAN/${sub.code}`, sub.vehicles) })) : bases(id, list)
  }));
  return motos.length ? [...groups, { key: "MOTOS", label: GROUP_TITLES.MOTOS, count: motos.length, children: bases("MOTOS", motos) }] : groups;
}

/** A frota de hoje mais as placas que só aparecem no período escolhido: sem cadastro, vão para Outros. */
export function scopeVehicles(vehicles: readonly ScopedVehicle[], plates: readonly string[]): ScopedVehicle[] {
  const known = new Set(vehicles.map((vehicle) => plateKey(vehicle.plate)));
  const missing = [...new Set(plates.map(plateKey))].filter((plate) => plate && !known.has(plate));
  return [...vehicles, ...missing.map((plate) => ({ plate }))];
}

/** Como o filtro se lê: "GERE, Poda, base Bacabal". */
export function groupOf(vehicle: ScopedVehicle): string {
  const [id] = scopePath(vehicle);
  return GROUP_TITLES[id as GroupId | "MOTOS"] ?? id;
}
export const baseLabel = (code: string) => BASE_LABELS[code] ?? (code || "Sem base");

/** As análises só das placas escolhidas, com os totais refeitos a partir delas. */
export function scopeInsights(insights: StopInsights, keep: (plate: string) => boolean): StopInsights {
  const rows = <T extends StopInsightRow>(list: T[]) => list.filter((row) => keep(plateKey(row.plate)));
  const own = insights.perVehicle.filter((vehicle) => keep(plateKey(vehicle.plate)));
  const sum = (key: "movingMinutes" | "fuelMinutes" | "hotelMinutes" | "fieldMinutes" | "distanceKm" | "cardKm" | "liters" | "spend" | "refills") => own.reduce((total, vehicle) => total + vehicle[key], 0);
  const count = (list: StopInsightRow[]) => list.reduce((total, row) => total + row.stopCount, 0);
  const [movingMinutes, fuelMinutes, hotelMinutes, fieldMinutes] = [sum("movingMinutes"), sum("fuelMinutes"), sum("hotelMinutes"), sum("fieldMinutes")];
  const [distanceKm, cardKm, liters] = [sum("distanceKm"), sum("cardKm"), sum("liters")];
  const { audit } = insights;
  const [semParada, postoSemCartao, postos, hoteis, menosProdutivas] = [rows(audit.semParada), rows(audit.postoSemCartao), rows(insights.postos), rows(insights.hoteis), rows(insights.menosProdutivas)];
  return {
    ...insights,
    deslocamento: rows(insights.deslocamento),
    primeiroServico: rows(insights.primeiroServico),
    postos,
    hoteis,
    paradas: rows(insights.paradas),
    menosProdutivas,
    foraDoCampo: rows(insights.foraDoCampo),
    audit: {
      ...audit,
      semParada,
      postoSemCartao,
      consumo: rows(audit.consumo),
      hodometro: rows(audit.hodometro),
      jornada: rows(audit.jornada),
      unmatchedCount: count(semParada),
      stationOnlyCount: count(postoSemCartao),
      fleetKmPerLiter: liters > 0 ? cardKm / liters : 0
    },
    perVehicle: own,
    totals: {
      movingMinutes, fuelMinutes, hotelMinutes, fieldMinutes,
      totalMinutes: movingMinutes + fuelMinutes + hotelMinutes + fieldMinutes,
      distanceKm, cardKm, liters, spend: sum("spend"), refillCount: sum("refills"), fuelTeams: postos.length, hotelTeams: hoteis.length
    },
    meta: { ...insights.meta, teamCount: menosProdutivas.length }
  };
}

export function readTeamScope(storage: Pick<Storage, "getItem"> | undefined): TeamScope {
  try {
    const saved = JSON.parse(storage?.getItem(TEAM_SCOPE_KEY) ?? "{}") as Partial<TeamScope>;
    return {
      groups: Array.isArray(saved.groups) ? saved.groups.filter((key): key is string => typeof key === "string" && key !== "") : [],
      base: typeof saved.base === "string" && saved.base ? saved.base : null
    };
  } catch {
    return ALL_TEAMS;
  }
}
