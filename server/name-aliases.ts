import type { DashboardData } from "../src/types";
import { store as defaultStore, type Store } from "./storage";

/**
 * Unificação de nomes de pessoas. As planilhas trazem a mesma pessoa escrita de jeitos diferentes;
 * a lista "grafia → nome oficial" fica no armazenamento (não no código) e é aplicada ao montar o painel,
 * então continua valendo quando as planilhas são reenviadas.
 */
export type Aliases = Record<string, string>;

const KEY = "teams/nomes.json";
const CACHE_MS = 30_000;
const FIELDS = ["responsavel", "supervisor", "coordenador", "gerencia"] as const;

const matchKey = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

let cache: { aliases: Aliases; checkedAt: number } | null = null;

export async function loadAliases(deps: { store?: Store } = {}): Promise<Aliases> {
  if (!deps.store && cache && Date.now() - cache.checkedAt < CACHE_MS) return cache.aliases;
  const bytes = await (deps.store ?? defaultStore).getBytes(KEY);
  const aliases = bytes ? ((JSON.parse(new TextDecoder().decode(bytes)) as { aliases?: Aliases }).aliases ?? {}) : {};
  if (!deps.store) cache = { aliases, checkedAt: Date.now() };
  return aliases;
}

export async function saveAliases(aliases: Aliases, deps: { store?: Store } = {}) {
  await (deps.store ?? defaultStore).putBytes(
    KEY,
    new TextEncoder().encode(JSON.stringify({ updatedAt: Date.now(), aliases })),
    "application/json"
  );
  if (!deps.store) cache = null;
}

export function applyAliases(dashboard: DashboardData, aliases: Aliases): DashboardData {
  const byKey = new Map(Object.entries(aliases).map(([from, to]) => [matchKey(from), to]));
  if (!byKey.size) return dashboard;
  return {
    ...dashboard,
    vehicles: dashboard.vehicles.map((vehicle) => {
      if (!vehicle.team) return vehicle;
      const team = { ...vehicle.team };
      for (const field of FIELDS) {
        const official = team[field] ? byKey.get(matchKey(team[field])) : undefined;
        if (official) team[field] = official;
      }
      return { ...vehicle, team };
    })
  };
}

/** O painel com os nomes unificados. Falha ao ler a lista não derruba o painel. */
export async function withAliases(dashboard: DashboardData): Promise<DashboardData> {
  try {
    return applyAliases(dashboard, await loadAliases());
  } catch {
    return dashboard;
  }
}
