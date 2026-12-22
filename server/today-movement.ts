import type { Coordinate, DashboardData, Vehicle } from "../src/types";
import { chooseKm } from "../src/map/travel";
import { getJson, putJson } from "./storage";
import { getLiveVehicleDay, isApiOwner } from "./trackceo";

/**
 * Km de hoje dos veículos ao vivo. O `todaymileage` da TrackCEO vem zerado ou muito baixo em vários
 * aparelhos, mesmo com o carro rodando; o km pelo percurso do dia é calculado e guardado aqui para conferir.
 */

interface Entry {
  km: number;
  movingMinutes: number;
  checkedAt: number;
  /** Último sinal de GPS do aparelho quando foi consultado: sem sinal novo, não há o que recalcular. */
  gpsAt: number;
}

export interface TodayCache {
  day: string;
  vehicles: Record<string, Entry>;
}

const KEY = "cache/trackceo-today.json";
const BRT_OFFSET_MS = 3 * 3600_000;
const RECHECK_IDLE_MS = 5 * 60_000;
const RECHECK_MOVED_MS = 15 * 60_000;
/** Hodômetro que conferiu com o percurso: basta uma olhada de vez em quando, para poupar a API. */
const RECHECK_TRUSTED_MS = 60 * 60_000;
/** Quantos desses por rodada (uma por minuto): a API aguenta ~1 chamada/s e quem abre um veículo também precisa dela. */
export const TRUSTED_PER_ROUND = 8;
const READER_REFRESH_MS = 20_000;
const SAVE_EVERY = 15;

const dayOf = (now: number) => new Date(now - BRT_OFFSET_MS).toISOString().slice(0, 10);

/** Troca pelo km do percurso o hodômetro que veio zerado ou bem abaixo dele. */
export function applyToday(dashboard: DashboardData, cache: TodayCache, now: number): DashboardData {
  if (dashboard.source !== "trackceo" || cache.day !== dayOf(now)) return dashboard;
  return {
    ...dashboard,
    vehicles: dashboard.vehicles.map((vehicle) => {
      const entry = cache.vehicles[vehicle.imei];
      if (!entry || !chooseKm(vehicle.distanceTodayKm, entry.km).byGps) return vehicle;
      return { ...vehicle, distanceTodayKm: entry.km, distanceByGps: true, movingMinutes: entry.movingMinutes };
    })
  };
}

/** O hodômetro do aparelho anda coerente: o painel mostra o km dele, não o do percurso. */
const trusted = (vehicle: Vehicle, entry: Entry | undefined) =>
  vehicle.distanceTodayKm > 0 && !(entry && (vehicle.distanceTodayKm === entry.km || chooseKm(vehicle.distanceTodayKm, entry.km).byGps));

/**
 * Aparelhos a consultar agora, por ordem: primeiro os que dependem do percurso (nunca consultados hoje, depois os
 * consultados há mais tempo); por último, os de hodômetro coerente, só para conferir.
 */
export function pickCandidates(dashboard: DashboardData, cache: TodayCache, now: number): string[] {
  const day = dayOf(now);
  const startOfDay = Date.parse(`${day}T00:00:00-03:00`);
  const entries = cache.day === day ? cache.vehicles : {};
  const due = dashboard.vehicles
    .filter((vehicle) => {
      if (!vehicle.imei || vehicle.lastUpdate < startOfDay) return false;
      const entry = entries[vehicle.imei];
      if (!entry) return true;
      if (vehicle.lastUpdate <= entry.gpsAt) return false;
      const wait = trusted(vehicle, entry) ? RECHECK_TRUSTED_MS : entry.km > 0 ? RECHECK_MOVED_MS : RECHECK_IDLE_MS;
      return now - entry.checkedAt > wait;
    })
    .sort(
      (a, b) =>
        Number(trusted(a, entries[a.imei])) - Number(trusted(b, entries[b.imei])) ||
        (entries[a.imei]?.checkedAt ?? 0) - (entries[b.imei]?.checkedAt ?? 0)
    );
  const firstTrusted = due.findIndex((vehicle) => trusted(vehicle, entries[vehicle.imei]));
  return (firstTrusted < 0 ? due : due.slice(0, firstTrusted + TRUSTED_PER_ROUND)).map((vehicle) => vehicle.imei);
}

/** Parado com o GPS oscilando soma metros; só conta se algum ponto teve velocidade de deslocamento. */
export function summarizeDay(day: {
  route: Array<Pick<Coordinate, "speed">>;
  distanceKm: number;
  movingMinutes: number;
}) {
  const moved = day.route.some((point) => (point.speed || 0) >= 5);
  return moved ? { km: day.distanceKm, movingMinutes: day.movingMinutes } : { km: 0, movingMinutes: 0 };
}

let cache: TodayCache = { day: "", vehicles: {} };
let checkedAt = 0;
let inflight: Promise<void> | null = null;

async function load() {
  // O dono escreve e já tem a versão atual; quem só lê relê de tempos em tempos.
  if (checkedAt && (inflight || Date.now() - checkedAt < READER_REFRESH_MS)) return cache;
  checkedAt = Date.now();
  const stored = await getJson<TodayCache>(KEY);
  if (stored?.day && stored.vehicles) cache = stored;
  return cache;
}

async function save() {
  try {
    await putJson(KEY, cache);
  } catch {
    // Sem gravar agora: a próxima rodada recalcula o que faltar.
  }
}

/** O painel ao vivo com o km de hoje já calculado. */
export async function withTodayKm(dashboard: DashboardData): Promise<DashboardData> {
  return applyToday(dashboard, await load(), Date.now());
}

/**
 * Calcula o km de hoje dos aparelhos pendentes até o prazo. Só o dono da API consulta a TrackCEO,
 * e só uma passada roda por vez.
 */
export function refreshTodayKm(
  dashboard: DashboardData,
  options: { deadlineAt?: number; onTick?: () => Promise<void> } = {}
): Promise<void> {
  if (!isApiOwner() || dashboard.source !== "trackceo") return Promise.resolve();
  inflight ??= (async () => {
    await load();
    let sinceSave = 0;
    for (const imei of pickCandidates(dashboard, cache, Date.now())) {
      if (options.deadlineAt && Date.now() >= options.deadlineAt) break;
      const day = dayOf(Date.now());
      if (cache.day !== day) cache = { day, vehicles: {} };
      const gpsAt = dashboard.vehicles.find((vehicle) => vehicle.imei === imei)?.lastUpdate ?? Date.now();
      const previous = cache.vehicles[imei];
      try {
        cache.vehicles[imei] = { ...summarizeDay(await getLiveVehicleDay(imei)), checkedAt: Date.now(), gpsAt };
      } catch {
        // Aparelho que falhou espera o intervalo antes de tentar de novo, sem perder o km anterior.
        cache.vehicles[imei] = { km: previous?.km ?? 0, movingMinutes: previous?.movingMinutes ?? 0, checkedAt: Date.now(), gpsAt: previous?.gpsAt ?? 0 };
      }
      sinceSave += 1;
      if (sinceSave >= SAVE_EVERY) {
        sinceSave = 0;
        await save();
      }
      await options.onTick?.();
    }
    if (sinceSave) await save();
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}
