import type { Coordinate, DashboardData, DayPlan, StopPoint, Vehicle, WorkshopOrder } from "../src/types";
import { BASES, annotateStopsWithBases } from "../src/map/bases";
import { plateKey } from "../src/map/checklist";
import { vehicleMoved } from "../src/map/movement";
import { visitsOf, type VisitState, type VisitTrace } from "../src/map/plan-visit";
import { markWorkday } from "../src/map/workday";
import { orderKeepingFromWork } from "../src/map/workshop";
import { placeName } from "./places";
import { getRouteAvailableDays, loadVehicleDays } from "./route-report";
import { buildDayPlan, loadSuspectChecker, readDayPlan } from "./sgpo";

/** Programado x Realizado: cada obra do SGPO nos últimos dias, com o que o percurso do carro mostra. */
export interface PlanVisitRow {
  /** Id da programação no SGPO. */
  id: number;
  day: string;
  prefix: string;
  vehicleId: string | null;
  plate: string | null;
  base: string;
  supervisor: string | null;
  category: string;
  time: string | null;
  /** Situação no SGPO. */
  status: string;
  note: string | null;
  pep: string | null;
  city: string | null;
  state: VisitState;
  arriveAt: number | null;
  leaveAt: number | null;
  minutes: number;
  still: boolean;
  shared: boolean;
  nearestM: number | null;
  /** O SGPO tem local, mas longe demais do município da obra. */
  suspect: boolean;
  /** Onde a equipe mais ficou no dia em que não foi à obra. */
  where: { label: string | null; minutes: number } | null;
  /** A OS que explica o carro não ter ido, só quando o resultado é "na oficina". */
  workshop: WorkshopOrder | null;
}

export interface PlanVisits {
  /** Do mais antigo ao mais novo; o último pode ser hoje. */
  days: string[];
  today: string;
  /** A leitura do SGPO está velha ou falhou. */
  stale: boolean;
  generatedAt: number;
  rows: PlanVisitRow[];
}

interface RawTrace {
  route: Coordinate[];
  stops: StopPoint[];
  distanceKm: number;
}
interface VehicleInfo {
  plate: string;
  base: string;
  supervisor: string | null;
}

export const baseOfPrefix = (prefix: string) => {
  const code = /\bMA-([A-Z]{3})/i.exec(prefix)?.[1].toUpperCase() ?? "";
  return BASES.some((base) => base.code === code) ? code : "";
};

function marked(raw: RawTrace, day: string, now: number): VisitTrace {
  const moved = vehicleMoved({ distanceTodayKm: raw.distanceKm, movingMinutes: 0, route: raw.route });
  const { stops } = markWorkday(annotateStopsWithBases(raw.stops, undefined), { day, now, moved, route: raw.route });
  return { route: raw.route, stops, moved };
}

export function visitRows(
  plan: DayPlan,
  vehicles: ReadonlyMap<string, VehicleInfo>,
  traceOf: (vehicleId: string) => RawTrace | null,
  { open, now, workshopOf = () => [] }: { open: boolean; now: number; workshopOf?: (plate: string, day: string) => WorkshopOrder[] }
): PlanVisitRow[] {
  return plan.teams.flatMap((team) => {
    const vehicle = team.vehicleId ? vehicles.get(team.vehicleId) : undefined;
    const raw = team.vehicleId ? traceOf(team.vehicleId) : null;
    const workshop = vehicle ? orderKeepingFromWork(workshopOf(vehicle.plate, plan.day), plan.day, now) : null;
    const visits = visitsOf(team.works, { vehicle: team.vehicleId !== null, trace: raw && raw.route.length ? marked(raw, plan.day, now) : null, open, workshop });
    return visits.map(({ work, longest, ...visit }): PlanVisitRow => ({
      id: work.id,
      day: plan.day,
      prefix: team.prefix,
      vehicleId: team.vehicleId,
      plate: vehicle?.plate ?? null,
      base: vehicle?.base || baseOfPrefix(team.prefix),
      supervisor: vehicle?.supervisor ?? null,
      category: (work.category ?? "").toLowerCase(),
      time: work.time,
      status: work.status,
      note: work.note,
      pep: work.pep,
      city: work.city,
      ...visit,
      suspect: work.suspect === true,
      where: longest && { label: placeName(longest), minutes: longest.minutes },
      workshop: visit.state === "workshop" ? workshop : null
    }));
  });
}

const infoOf = (vehicles: Vehicle[]) =>
  new Map(vehicles.map((vehicle): [string, VehicleInfo] => [vehicle.id, { plate: vehicle.plate, base: (vehicle.team?.base ?? "").trim().toUpperCase(), supervisor: vehicle.team?.supervisor || null }]));
const planVehicles = (vehicles: Vehicle[]) => vehicles.map((vehicle) => ({ id: vehicle.id, name: vehicle.name, prefix: vehicle.team?.prefix ?? null }));

export interface PlanVisitSources {
  /** Painel de um dia do histórico, com o cadastro das equipes. */
  history: (day: string) => Promise<DashboardData>;
  /** Painel ao vivo; null quando não há. */
  live: () => Promise<DashboardData | null>;
  /** Percursos de hoje já guardados, pelo id do veículo; não consulta a TrackCEO. */
  todayTraces: (vehicles: Vehicle[], day: string) => Promise<ReadonlyMap<string, RawTrace>>;
}

/** A equipe sem carro com percurso no dia fica com o carro que tem nos outros dias: "sem percurso" não é "sem veículo". */
export const fillTeams = (ofDay: DayPlan, ofFleet: DayPlan): DayPlan => {
  const known = new Map(ofFleet.teams.map((team) => [team.prefix, team]));
  return { ...ofDay, teams: ofDay.teams.map((team) => (team.vehicleId ? team : (known.get(team.prefix) ?? team))) };
};

const DAY_MS = 86_400_000;
export const MAX_DAYS = 14;
const CACHE_MS = 5 * 60_000;
let cache: { key: string; at: number; value: Promise<PlanVisits> } | null = null;

async function compute(closed: string[], today: string, sources: PlanVisitSources, now: number): Promise<PlanVisits> {
  // Uma referência só para todos os dias: ela já cobre 20 dias para trás.
  const isSuspect = await loadSuspectChecker(today);
  let stale = false;
  const planOf = async (day: string, vehicles: Vehicle[]) => {
    const { items, meta } = await readDayPlan(day);
    const plan = buildDayPlan(day, items, planVehicles(vehicles), meta, now, isSuspect);
    stale ||= plan.stale;
    return plan;
  };

  const past = async () => {
    const last = closed[closed.length - 1];
    if (!last) return [];
    // Cada dia do histórico traz só os carros que têm percurso nele.
    const byDay = await Promise.all(closed.map(async (day) => ({ day, vehicles: (await sources.history(day)).vehicles })));
    const fleet = [...new Map(byDay.flatMap(({ vehicles }) => vehicles.map((vehicle) => [vehicle.id, vehicle] as const))).values()];
    const plans = await Promise.all(byDay.map(async ({ day, vehicles }) => fillTeams(await planOf(day, vehicles), await planOf(day, fleet))));
    const wanted = new Set(plans.flatMap((plan) => plan.teams.flatMap((team) => team.vehicleId ?? [])));
    const loaded = await loadVehicleDays((Date.parse(last) - Date.parse(closed[0])) / DAY_MS + 1, wanted);
    const traces = new Map((loaded?.vehicles ?? []).flatMap((vehicle) => vehicle.days.map((day) => [`${vehicle.id}|${day.day}`, day] as const)));
    const info = infoOf(fleet);
    // Pela placa: o carro que passou o dia desligado na oficina está no painel dele só pelo cadastro, com outro id.
    const orders = new Map(byDay.flatMap(({ day, vehicles }) => vehicles.flatMap((vehicle) => (vehicle.workshop ? [[`${plateKey(vehicle.plate)}|${day}`, vehicle.workshop] as const] : []))));
    const workshopOf = (plate: string, day: string) => orders.get(`${plateKey(plate)}|${day}`) ?? [];
    return plans.flatMap((plan) => visitRows(plan, info, (id) => traces.get(`${id}|${plan.day}`) ?? null, { open: false, now, workshopOf }));
  };

  const present = async () => {
    const live = await sources.live().catch(() => null);
    if (!live) return null;
    const plan = await planOf(today, live.vehicles);
    const byId = new Map(live.vehicles.map((vehicle) => [vehicle.id, vehicle]));
    const traces = await sources.todayTraces(plan.teams.flatMap((team) => byId.get(team.vehicleId ?? "") ?? []), today);
    const orders = new Map(live.vehicles.map((vehicle) => [vehicle.plate, vehicle.workshop ?? []]));
    return visitRows(plan, infoOf(live.vehicles), (id) => traces.get(id) ?? null, { open: true, now, workshopOf: (plate) => orders.get(plate) ?? [] });
  };

  const [before, current] = await Promise.all([past(), present()]);
  return { days: current ? [...closed, today] : closed, today, stale, generatedAt: now, rows: [...before, ...(current ?? [])] };
}

/** Os últimos `count` dias fechados do histórico e hoje. O cálculo fica guardado por 5 minutos e serve a qualquer período. */
export async function planVisits(count: number, sources: PlanVisitSources, now = Date.now()): Promise<PlanVisits> {
  const today = new Date(now - 3 * 3600_000).toISOString().slice(0, 10);
  const closed = (await getRouteAvailableDays()).filter((day) => day < today).slice(-MAX_DAYS);
  const key = `${today}|${closed.join(",")}`;
  if (!cache || cache.key !== key || now - cache.at >= CACHE_MS) {
    const value = compute(closed, today, sources, now);
    const entry = { key, at: now, value };
    cache = entry;
    // Falha não fica guardada: a próxima abertura tenta de novo.
    value.catch(() => {
      if (cache === entry) cache = null;
    });
  }
  const all = await cache.value;
  const days = [...closed.slice(-count), ...(all.days.includes(today) ? [today] : [])];
  return { ...all, days, rows: all.rows.filter((row) => days.includes(row.day)) };
}
