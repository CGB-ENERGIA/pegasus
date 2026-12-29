import * as XLSX from "xlsx";
import type { DashboardData, Vehicle, VehicleTeam } from "../src/types";
import { isAdminRole, isReserveRole } from "../src/map/team-groups";
import { store as defaultStore, type Store } from "./storage";
import type { TeamRecord } from "./teams";

/** Veículo da planilha de frota: a placa liga cada veículo ao processo (GSTC, GOMAN, GERE, SPOT…). */
export interface FleetRecord {
  plate: string;
  prefixo: string;
  processo: string;
  /** Na planilha de frota a coluna GERÊNCIA traz o nome do coordenador. */
  coordenador: string;
  supervisor: string;
  responsavel: string;
  /** Código da base (BCB, STI, ITM, PDS, PDT, BDC, TODAS). Vazio quando a planilha não traz. */
  base: string;
  /** TIPO da frota (ex.: MOTO, MUNCK, PICAPE LEVE). Vazio quando a planilha não traz. */
  tipo: string;
  /** SETOR da frota (ADM, OPERACIONAL, FROTA, RESERVA…). Vazio quando a planilha não traz. */
  setor: string;
  status: string;
}

const REQUIRED = ["PLACA", "PREFIXO", "PROCESSO", "SUPERVISOR", "GERÊNCIA", "RESPONSÁVEL", "STATUS"] as const;

const cell = (value: unknown) => String(value ?? "").trim();
/** Prefixo de equipe, ex.: MA-STI-O007M (cargos como TÉCNICO DE OBRAS não batem). */
const TEAM_PREFIX = /^[A-Z]{2}-[A-Z]{3}-/;
/** Placa em forma comparável: maiúscula, sem traço nem espaço. */
export const plateKey = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function parseFleetWorkbook(buffer: ArrayBuffer | Buffer): FleetRecord[] {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error("A planilha de frota está vazia.");
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  const header = (rows[0] ?? []).map(cell);
  const missing = REQUIRED.filter((name) => !header.includes(name));
  if (missing.length) {
    throw new Error(`A planilha não tem as colunas ${missing.join(", ")}. Use a planilha de frota exportada do sistema.`);
  }
  const at = (name: string) => header.indexOf(name);
  const baseAt = at("BASE");
  const tipoAt = at("TIPO");
  const setorAt = at("SETOR");
  const records: FleetRecord[] = [];
  for (const row of rows.slice(1)) {
    const plate = plateKey(cell(row[at("PLACA")]));
    if (!plate) continue;
    const status = cell(row[at("STATUS")]).toUpperCase();
    records.push({
      plate,
      prefixo: cell(row[at("PREFIXO")]),
      processo: cell(row[at("PROCESSO")]).toUpperCase(),
      coordenador: cell(row[at("GERÊNCIA")]),
      supervisor: cell(row[at("SUPERVISOR")]),
      responsavel: cell(row[at("RESPONSÁVEL")]),
      base: baseAt >= 0 ? cell(row[baseAt]).toUpperCase() : "",
      tipo: tipoAt >= 0 ? cell(row[tipoAt]).toUpperCase() : "",
      setor: setorAt >= 0 ? cell(row[setorAt]).toUpperCase() : "",
      status
    });
  }
  return records;
}

/**
 * Veículo sem equipe no cadastro recebe o processo da frota (pela placa). Equipe já cadastrada não muda.
 * `gerenciaByCoordenador` vem do cadastro de equipes: a frota só traz o coordenador.
 */
export function attachFleet(
  dashboard: DashboardData,
  fleet: FleetRecord[],
  gerenciaByCoordenador: Map<string, string>
): DashboardData {
  if (!fleet.length) return dashboard;
  const byPlate = new Map(fleet.map((record) => [record.plate, record]));
  const processoByPrefix = uniqueProcessoByPrefix(fleet);
  const attached = [...dashboard.vehicles, ...silentFleetVehicles(dashboard.vehicles, fleet)].map((vehicle) => {
      const record = byPlate.get(plateKey(vehicle.plate ?? ""));
      if (!record) {
        // Equipe do cadastro cuja placa não está na frota: usa o processo da frota do mesmo prefixo, quando há um só.
        const processo = vehicle.team ? processoByPrefix.get(vehicle.team.prefix) : undefined;
        return processo && vehicle.team ? { ...vehicle, team: { ...vehicle.team, processo } } : vehicle;
      }
      // O tipo vale para qualquer veículo da frota, mesmo quando a equipe já vem do cadastro.
      const typed = {
        ...vehicle,
        ...(record.tipo ? { vehicleType: record.tipo } : {}),
        ...(record.setor ? { sector: record.setor } : {}),
        // Cargo administrativo (ex.: técnico de planejamento) é ADM, mesmo com setor operacional.
        ...(isReserveRole(record.prefixo) ? { sector: "RESERVA" } : {}),
        ...(isAdminRole(record.prefixo) ? { sector: "ADM" } : {})
      };
      // A frota é a fonte do processo, do prefixo e da base: o cadastro antigo de equipes pode ainda dizer outra coisa.
      // Cargo na coluna PREFIXO (ex.: TÉCNICO DE OBRAS) não é prefixo de equipe e não troca o do cadastro.
      if (typed.team) {
        const prefix = TEAM_PREFIX.test(record.prefixo) ? record.prefixo : typed.team.prefix;
        const base = record.base || typed.team.base;
        return { ...typed, team: { ...typed.team, prefix, base, ...(record.processo ? { processo: record.processo } : {}) } };
      }
      const team: VehicleTeam = {
        prefix: record.prefixo,
        name: record.prefixo,
        responsavel: record.responsavel,
        supervisor: record.supervisor,
        coordenador: record.coordenador,
        gerencia: gerenciaByCoordenador.get(record.coordenador) ?? "",
        base: record.base,
        processo: record.processo
      };
      return { ...typed, team };
  });
  return { ...dashboard, vehicles: attached };
}

/** Processo da frota por prefixo de equipe, só quando todas as placas com aquele prefixo têm o mesmo processo. */
function uniqueProcessoByPrefix(fleet: FleetRecord[]): Map<string, string> {
  const byPrefix = new Map<string, Set<string>>();
  for (const record of fleet) {
    if (!TEAM_PREFIX.test(record.prefixo) || !record.processo) continue;
    byPrefix.set(record.prefixo, (byPrefix.get(record.prefixo) ?? new Set<string>()).add(record.processo));
  }
  return new Map([...byPrefix].filter(([, processos]) => processos.size === 1).map(([prefix, processos]) => [prefix, [...processos][0]]));
}

/**
 * Veículo da frota (não inativo) sem nenhuma posição no painel: entra na lista como sem comunicação.
 * Coordenadas 0,0 = sem ponto no mapa. Equipe, setor e tipo vêm do mesmo caminho dos demais veículos.
 */
function silentFleetVehicles(vehicles: Vehicle[], fleet: FleetRecord[]): Vehicle[] {
  const seen = new Set(vehicles.map((vehicle) => plateKey(vehicle.plate ?? "")));
  return fleet
    .filter((record) => record.status !== "INATIVO" && !seen.has(record.plate))
    .map((record) => ({
      id: `fleet:${record.plate}`,
      imei: "",
      name: record.prefixo || record.plate,
      plate: record.plate,
      driver: "Não informado",
      status: "offline",
      speed: 0,
      latitude: 0,
      longitude: 0,
      heading: 0,
      lastUpdate: 0,
      stoppedMinutes: 0,
      distanceTodayKm: 0,
      route: [],
      stops: [],
      repeatedSegments: 0
    }));
}

export function gerenciasByCoordenador(teams: TeamRecord[]): Map<string, string> {
  return new Map(teams.map((team) => [team.coordenador, team.gerencia]));
}

const FLEET_KEY = "teams/frota.json";

export async function loadFleet(deps: { store?: Store } = {}): Promise<{ fleet: FleetRecord[]; updatedAt: number | null }> {
  try {
    const bytes = await (deps.store ?? defaultStore).getBytes(FLEET_KEY);
    if (!bytes) return { fleet: [], updatedAt: null };
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { fleet?: FleetRecord[]; updatedAt?: number };
    return { fleet: Array.isArray(parsed.fleet) ? parsed.fleet : [], updatedAt: parsed.updatedAt ?? null };
  } catch {
    return { fleet: [], updatedAt: null };
  }
}

export async function saveFleet(fleet: FleetRecord[], deps: { store?: Store } = {}) {
  const updatedAt = Date.now();
  await (deps.store ?? defaultStore).putBytes(
    FLEET_KEY,
    new TextEncoder().encode(JSON.stringify({ updatedAt, fleet })),
    "application/json"
  );
  return updatedAt;
}

export interface FleetStatus {
  configured: boolean;
  updatedAt: number | null;
  /** Linhas ativas da planilha. */
  records: number;
  /** Veículos do painel encontrados pela placa na frota. */
  matchedVehicles: number;
}

export function buildFleetStatus(
  dashboard: DashboardData,
  fleet: FleetRecord[],
  updatedAt: number | null
): FleetStatus {
  const plates = new Set(fleet.map((record) => record.plate));
  return {
    configured: fleet.length > 0,
    updatedAt,
    records: fleet.length,
    matchedVehicles: dashboard.vehicles.filter((vehicle) => plates.has(plateKey(vehicle.plate ?? ""))).length
  };
}

export async function importFleet(
  bytes: ArrayBuffer | Buffer,
  dashboard: DashboardData,
  deps: { store?: Store } = {}
): Promise<FleetStatus> {
  const fleet = parseFleetWorkbook(bytes);
  if (!fleet.length) throw new Error("A planilha de frota não tem nenhum veículo ativo.");
  const updatedAt = await saveFleet(fleet, deps);
  fleetCache = null;
  return buildFleetStatus(dashboard, fleet, updatedAt);
}

let fleetCache: { fleet: FleetRecord[]; checkedAt: number } | null = null;
const FLEET_CACHE_MS = 30_000;

/** Aplica a frota ao painel (com cache curto, como as equipes). */
export async function withFleet(dashboard: DashboardData, teams: TeamRecord[], deps: { store?: Store } = {}): Promise<DashboardData> {
  if (!fleetCache || Date.now() - fleetCache.checkedAt > FLEET_CACHE_MS) {
    fleetCache = { fleet: (await loadFleet(deps)).fleet, checkedAt: Date.now() };
  }
  return attachFleet(dashboard, fleetCache.fleet, gerenciasByCoordenador(teams));
}

/**
 * Gerência que ficou vazia, pelos outros carros do mesmo coordenador. Rode depois de unificar os nomes: a frota não
 * traz gerência, e o coordenador escrito de outro jeito no cadastro de equipes não era reconhecido.
 */
export function fillGerencia(dashboard: DashboardData): DashboardData {
  const known = new Map<string, Set<string>>();
  for (const { team } of dashboard.vehicles) {
    if (team?.coordenador && team.gerencia) known.set(team.coordenador, (known.get(team.coordenador) ?? new Set<string>()).add(team.gerencia));
  }
  const managers = new Set([...known.values()].flatMap((names) => [...names]));
  return {
    ...dashboard,
    vehicles: dashboard.vehicles.map((vehicle) => {
      const team = vehicle.team;
      if (!team?.coordenador || team.gerencia) return vehicle;
      const names = known.get(team.coordenador);
      const gerencia = managers.has(team.coordenador) ? team.coordenador : names?.size === 1 ? [...names][0] : "";
      return gerencia ? { ...vehicle, team: { ...team, gerencia } } : vehicle;
    })
  };
}

export async function fleetStatus(dashboard: DashboardData, deps: { store?: Store } = {}): Promise<FleetStatus> {
  const { fleet, updatedAt } = await loadFleet(deps);
  return buildFleetStatus(dashboard, fleet, updatedAt);
}
