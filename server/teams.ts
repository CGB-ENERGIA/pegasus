import * as XLSX from "xlsx";
import type { DashboardData, VehicleTeam } from "../src/types";
import { nameParts, normalizeKey } from "./keys";
import { onVercel, store as defaultStore, type Store } from "./storage";

export { normalizeKey };

/** Equipe do cadastro (planilha de equipes). */
export interface TeamRecord {
  prefix: string;
  name: string;
  responsavel: string;
  supervisor: string;
  coordenador: string;
  gerencia: string;
  base: string;
  processo: string;
  active: boolean;
}

const COLUMNS = ["Prefixo", "Nome", "Responsável", "Supervisor", "Coordenador", "Gerência", "Base", "Processo", "Status"] as const;

const cell = (value: unknown) => String(value ?? "").trim();

/**
 * Lê a planilha de equipes (primeira aba). Os cabeçalhos são exatos; coluna ausente lança erro que a
 * nomeia. Linha sem Prefixo é ignorada; célula vazia vira texto vazio.
 */
export function parseTeamsWorkbook(buffer: ArrayBuffer | Buffer): TeamRecord[] {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error("A planilha está vazia.");

  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  const header = (rows[0] ?? []).map(cell);
  const missing = COLUMNS.filter((column) => !header.includes(column));
  if (missing.length) {
    throw new Error(`A planilha não tem ${missing.length > 1 ? "as colunas" : "a coluna"} ${missing.join(", ")}.`);
  }

  const at = (row: unknown[], column: (typeof COLUMNS)[number]) => cell(row[header.indexOf(column)]);
  const teams: TeamRecord[] = [];
  for (const row of rows.slice(1)) {
    const prefix = at(row, "Prefixo");
    if (!prefix) continue;
    teams.push({
      prefix,
      name: at(row, "Nome"),
      responsavel: at(row, "Responsável"),
      supervisor: at(row, "Supervisor"),
      coordenador: at(row, "Coordenador"),
      gerencia: at(row, "Gerência"),
      base: at(row, "Base"),
      processo: at(row, "Processo"),
      active: at(row, "Status").toLowerCase() === "ativo"
    });
  }
  return teams;
}

export interface TeamMatch {
  byDevice: Map<string, TeamRecord>;
  /** Equipes ativas sem nenhum aparelho. */
  unmatchedTeams: TeamRecord[];
  /** Equipes que disputam mais de um aparelho sem desempate: ninguém fica com elas. */
  ambiguousTeams: TeamRecord[];
  unmatchedDeviceIds: string[];
}

/**
 * Liga cada aparelho à equipe cujo prefixo aparece no nome dele. Pedaço exato do nome vence; sem
 * pedaço exato vale o prefixo mais longo; empate não liga ninguém. Se uma equipe sobra para mais de
 * um aparelho, fica só o aparelho em que ela é exata (se for um só), senão nenhum.
 */
export function matchTeams(devices: Array<{ id: string; name: string }>, teams: TeamRecord[]): TeamMatch {
  const active = teams.filter((team) => team.active && normalizeKey(team.prefix));
  const keyOf = new Map(active.map((team) => [team, normalizeKey(team.prefix)]));

  type Choice = { team: TeamRecord; exact: boolean };
  const choice = new Map<string, Choice>();

  for (const device of devices) {
    const whole = normalizeKey(device.name);
    const parts = nameParts(device.name);
    const candidates = active.filter((team) => whole.includes(keyOf.get(team) as string));
    if (!candidates.length) continue;

    const exact = candidates.filter((team) => parts.has(keyOf.get(team) as string));
    if (exact.length) {
      if (exact.length === 1) choice.set(device.id, { team: exact[0], exact: true });
      continue;
    }
    const longest = Math.max(...candidates.map((team) => (keyOf.get(team) as string).length));
    const top = candidates.filter((team) => (keyOf.get(team) as string).length === longest);
    if (top.length === 1) choice.set(device.id, { team: top[0], exact: false });
  }

  const byTeam = new Map<TeamRecord, string[]>();
  for (const [deviceId, { team }] of choice) byTeam.set(team, [...(byTeam.get(team) ?? []), deviceId]);

  const ambiguousTeams: TeamRecord[] = [];
  for (const [team, deviceIds] of byTeam) {
    if (deviceIds.length < 2) continue;
    const exact = deviceIds.filter((id) => choice.get(id)?.exact);
    for (const id of deviceIds) choice.delete(id);
    if (exact.length === 1) choice.set(exact[0], { team, exact: true });
    else ambiguousTeams.push(team);
  }

  const byDevice = new Map<string, TeamRecord>([...choice].map(([id, { team }]) => [id, team]));
  const used = new Set(byDevice.values());
  const ambiguous = new Set(ambiguousTeams);
  return {
    byDevice,
    unmatchedTeams: active.filter((team) => !used.has(team) && !ambiguous.has(team)),
    ambiguousTeams,
    unmatchedDeviceIds: devices.filter((device) => !byDevice.has(device.id)).map((device) => device.id)
  };
}

// ---------------------------------------------------------------------------
// Guarda do cadastro, anexo ao painel e status
// ---------------------------------------------------------------------------

const TEAMS_KEY = "teams/equipes.json";

export async function loadTeams(deps: { store?: Store } = {}): Promise<{ teams: TeamRecord[]; updatedAt: number | null }> {
  try {
    const bytes = await (deps.store ?? defaultStore).getBytes(TEAMS_KEY);
    if (!bytes) return { teams: [], updatedAt: null };
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { teams?: TeamRecord[]; updatedAt?: number };
    return { teams: Array.isArray(parsed.teams) ? parsed.teams : [], updatedAt: parsed.updatedAt ?? null };
  } catch {
    return { teams: [], updatedAt: null };
  }
}

/** Substitui o cadastro inteiro. Devolve o instante da gravação. */
export async function saveTeams(teams: TeamRecord[], deps: { store?: Store } = {}) {
  const updatedAt = Date.now();
  await (deps.store ?? defaultStore).putBytes(
    TEAMS_KEY,
    new TextEncoder().encode(JSON.stringify({ updatedAt, teams })),
    "application/json"
  );
  cache = null;
  return updatedAt;
}

function toVehicleTeam(team: TeamRecord): VehicleTeam {
  const { prefix, name, responsavel, supervisor, coordenador, gerencia, base, processo } = team;
  return { prefix, name, responsavel, supervisor, coordenador, gerencia, base, processo };
}

/** Cópia do painel com `team` nos veículos que casam com uma equipe ativa do cadastro. */
export function attachTeams(dashboard: DashboardData, teams: TeamRecord[]): DashboardData {
  if (!teams.length) return dashboard;
  const { byDevice } = matchTeams(
    dashboard.vehicles.map((vehicle) => ({ id: vehicle.id, name: vehicle.name })),
    teams
  );
  return {
    ...dashboard,
    vehicles: dashboard.vehicles.map((vehicle) => {
      const team = byDevice.get(vehicle.id);
      return team ? { ...vehicle, team: toVehicleTeam(team) } : vehicle;
    })
  };
}

let cache: { teams: TeamRecord[]; checkedAt: number } | null = null;
/** No Vercel cada leitura vai ao armazenamento: confere com menos frequência. */
const CACHE_MS = onVercel ? 30_000 : 3_000;

/** `attachTeams` com o cadastro lido (e guardado em memória por alguns segundos). */
export async function withTeams(dashboard: DashboardData, deps: { store?: Store } = {}): Promise<DashboardData> {
  if (!cache || Date.now() - cache.checkedAt > CACHE_MS) {
    cache = { teams: (await loadTeams(deps)).teams, checkedAt: Date.now() };
  }
  return attachTeams(dashboard, cache.teams);
}

export interface TeamsStatus {
  configured: boolean;
  updatedAt: number | null;
  /** Linhas do cadastro (ativas e inativas). */
  teams: number;
  /** Aparelhos ligados a uma equipe. */
  matched: number;
  unmatchedTeams: string[];
  ambiguousTeams: string[];
  devicesWithoutTeam: number;
}

export function buildTeamsStatus(
  vehicles: Array<{ id: string; name: string }>,
  teams: TeamRecord[],
  updatedAt: number | null
): TeamsStatus {
  const match = matchTeams(vehicles, teams);
  return {
    configured: teams.length > 0,
    updatedAt,
    teams: teams.length,
    matched: match.byDevice.size,
    unmatchedTeams: match.unmatchedTeams.map((team) => team.prefix),
    ambiguousTeams: match.ambiguousTeams.map((team) => team.prefix),
    devicesWithoutTeam: match.unmatchedDeviceIds.length
  };
}

/** Lê a planilha, substitui o cadastro e devolve o status. Planilha inválida lança e não altera nada. */
export async function importTeams(
  bytes: ArrayBuffer | Buffer,
  vehicles: Array<{ id: string; name: string }>,
  deps: { store?: Store } = {}
): Promise<TeamsStatus> {
  const teams = parseTeamsWorkbook(bytes);
  if (!teams.length) throw new Error("A planilha não tem nenhuma equipe.");
  const updatedAt = await saveTeams(teams, deps);
  return buildTeamsStatus(vehicles, teams, updatedAt);
}
