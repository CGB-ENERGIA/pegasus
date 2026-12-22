import type { DashboardData } from "../src/types";
import { withTrails } from "../src/map/trail";
import { getJson, onVercel, putJson, store } from "./storage";
import { refreshTodayKm, withTodayKm } from "./today-movement";
import { getTrackceoDashboard, isApiOwner } from "./trackceo";

/**
 * Painel ao vivo. Quem é "dono" da API (processo local, ou a tarefa agendada no Vercel) consulta a
 * TrackCEO e grava o resultado; no Vercel, as requisições dos usuários só leem o que foi gravado,
 * assim nenhuma visita dispara chamadas à API (que sustenta ~1 chamada/s).
 */

const LIVE_KEY = "cache/live-dashboard.json";
const OWNER_CACHE_MS = 30_000;
const READER_CACHE_MS = 5_000;
/** Posição gravada há mais que isso é considerada parada (a tarefa agendada falhou). */
const MAX_STORED_AGE_MS = 5 * 60_000;

interface StoredLive {
  savedAt: number;
  dashboard: DashboardData;
}

let memory: { value: DashboardData; savedAt: number; checkedAt: number } | null = null;
let inflight: Promise<DashboardData> | null = null;

/** Consulta a TrackCEO agora e grava (só para o "dono" da API). */
export async function refreshLiveDashboard(): Promise<DashboardData> {
  inflight ??= getTrackceoDashboard()
    .then(async (raw) => {
      // A tarefa agendada pode começar sem memória: o rastro continua do que ela gravou na volta anterior.
      const before = memory?.value ?? (onVercel ? (await getJson<StoredLive>(LIVE_KEY).catch(() => null))?.dashboard : null);
      const value = await withTodayKm({ ...raw, vehicles: withTrails(before?.vehicles ?? null, raw.vehicles, Date.now()) });
      const savedAt = Date.now();
      memory = { value, savedAt, checkedAt: savedAt };
      if (onVercel) {
        const payload: StoredLive = { savedAt, dashboard: value };
        await putJson(LIVE_KEY, payload);
      }
      return value;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Idade (ms) da última posição gravada; infinito se não houver. */
export async function storedLiveAgeMs() {
  const stored = await getJson<StoredLive>(LIVE_KEY);
  return stored ? Date.now() - stored.savedAt : Number.POSITIVE_INFINITY;
}

export async function getLiveDashboard(): Promise<DashboardData> {
  if (isApiOwner()) {
    const value = memory && Date.now() - memory.savedAt < OWNER_CACHE_MS ? memory.value : await refreshLiveDashboard();
    // Local: o km de hoje é calculado em segundo plano. No Vercel quem chama é a tarefa agendada, com prazo.
    // Se o local usa o armazenamento da produção, a tarefa de lá já calcula: repetir aqui estoura o limite da conta.
    if (!onVercel && store.kind === "fs") void refreshTodayKm(value).catch(() => undefined);
    return withTodayKm(value);
  }

  // Só leitura: usa o que a tarefa agendada gravou.
  if (memory && Date.now() - memory.checkedAt < READER_CACHE_MS) return memory.value;
  const stored = await getJson<StoredLive>(LIVE_KEY);
  if (!stored || Date.now() - stored.savedAt > MAX_STORED_AGE_MS) {
    throw new Error("Posição ao vivo ainda não disponível.");
  }
  memory = { value: stored.dashboard, savedAt: stored.savedAt, checkedAt: Date.now() };
  return stored.dashboard;
}
