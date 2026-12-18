import type { Vehicle, VehicleTeam } from "../types";
import { vehicleMoved } from "./movement";

/** Filtros da tela principal. Gerência → Coordenador → Supervisor; Tipo = Processo. */
export interface TeamFilters {
  gerencia: string | null;
  coordenador: string | null;
  supervisor: string | null;
}

export const NO_FILTERS: TeamFilters = { gerencia: null, coordenador: null, supervisor: null };

/** Só os filtros que existem hoje: um valor antigo salvo (como o Tipo, que saiu) não conta. */
export function hasActiveFilters(filters: TeamFilters) {
  return Boolean(filters.gerencia || filters.coordenador || filters.supervisor);
}

type WithTeam = { team?: VehicleTeam };

/** Sem filtro: todos (inclusive sem equipe). Com filtro: só quem tem equipe igual em todos os campos. */
export function applyTeamFilters<T extends WithTeam>(vehicles: T[], filters: TeamFilters): T[] {
  if (!hasActiveFilters(filters)) return vehicles;
  return vehicles.filter((vehicle) => {
    const team = vehicle.team;
    if (!team) return false;
    return (
      (!filters.gerencia || team.gerencia === filters.gerencia) &&
      (!filters.coordenador || team.coordenador === filters.coordenador) &&
      (!filters.supervisor || team.supervisor === filters.supervisor)
    );
  });
}

export interface FilterOptions {
  gerencias: string[];
  coordenadores: string[];
  supervisores: string[];
}

const sorted = (values: Iterable<string>) =>
  [...new Set([...values].filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));

/**
 * Nomes que são coordenador ou gerente. A mesma pessoa costuma constar como supervisora do próprio
 * carro, então vale o papel predominante: quem aparece como coordenador ou gerente pelo menos tantas
 * vezes quanto como supervisor não entra na lista de supervisores.
 */
function leaders(teams: VehicleTeam[]): Set<string> {
  const above = new Map<string, number>();
  const below = new Map<string, number>();
  const add = (map: Map<string, number>, name: string) => {
    if (name) map.set(name, (map.get(name) ?? 0) + 1);
  };
  for (const team of teams) {
    add(above, team.coordenador);
    add(above, team.gerencia);
    add(below, team.supervisor);
  }
  return new Set([...above].filter(([name, count]) => count >= (below.get(name) ?? 0)).map(([name]) => name));
}

/** Opções de cada filtro, em cascata: cada nível só lista o que existe sob a seleção dos de cima. */
export function filterOptions(vehicles: WithTeam[], filters: TeamFilters): FilterOptions {
  const teams = vehicles.map((vehicle) => vehicle.team).filter((team): team is VehicleTeam => Boolean(team));
  const leading = leaders(teams);
  const under = (pick: (keys: TeamFilters) => Partial<TeamFilters>) =>
    teams.filter((team) => {
      const wanted = pick(filters);
      return (
        (!wanted.gerencia || team.gerencia === wanted.gerencia) &&
        (!wanted.coordenador || team.coordenador === wanted.coordenador) &&
        (!wanted.supervisor || team.supervisor === wanted.supervisor)
      );
    });

  return {
    gerencias: sorted(teams.map((team) => team.gerencia)),
    coordenadores: sorted(under((f) => ({ gerencia: f.gerencia })).map((team) => team.coordenador)),
    supervisores: sorted(
      under((f) => ({ gerencia: f.gerencia, coordenador: f.coordenador }))
        .map((team) => team.supervisor)
        .filter((name) => !leading.has(name))
    )
  };
}

/**
 * Descarta a seleção que não existe mais nas opções (de cima para baixo): quando um nível cai,
 * os de baixo também. Evita deixar o mapa vazio por causa de um filtro salvo que sumiu.
 */
export function normalizeFilters(filters: TeamFilters, options: FilterOptions): TeamFilters {
  const levels: Array<[keyof TeamFilters, string[]]> = [
    ["gerencia", options.gerencias],
    ["coordenador", options.coordenadores],
    ["supervisor", options.supervisores]
  ];
  const result: TeamFilters = { ...NO_FILTERS };
  for (const [key, allowed] of levels) {
    const value = filters[key];
    if (value && allowed.includes(value)) result[key] = value;
    else if (value) break; // este nível caiu: limpa também os de baixo
  }
  return result;
}

/** Rodaram = veículos que se moveram, pela regra de movimento do sistema. */
export function countRodaram(vehicles: Vehicle[]) {
  const rodaram = vehicles.filter((vehicle) => vehicleMoved(vehicle)).length;
  return { rodaram, naoRodaram: vehicles.length - rodaram };
}

const FILTER_LABELS: Record<keyof TeamFilters, string> = {
  gerencia: "Gerência",
  coordenador: "Coordenador",
  supervisor: "Supervisor"
};

/** Texto curto da seleção de equipe, na ordem da tela ("Gerência: X · Supervisor: Y"). Vazio = sem filtro. */
export function describeFilters(filters: TeamFilters): string {
  return (Object.keys(FILTER_LABELS) as Array<keyof TeamFilters>)
    .filter((key) => filters[key])
    .map((key) => `${FILTER_LABELS[key]}: ${filters[key]}`)
    .join(" · ");
}
