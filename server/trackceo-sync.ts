import {
  historyTargetDays,
  pendingHistoryDays,
  readStatus,
  syncHistory,
  writeStatus,
  type HistorySyncProgress
} from "./history";
import { getLiveDashboard, refreshLiveDashboard } from "./live";
import { refreshTodayKm } from "./today-movement";
import { getJson, onVercel, putJson } from "./storage";
import { asApiOwner, ensureMileageDays, warmTrackceo } from "./trackceo";

export interface TrackceoSyncStatus {
  configured: boolean;
  running: boolean;
  state: "idle" | "running" | "ok" | "error";
  message: string;
  startedAt: number | null;
  finishedAt: number | null;
  updatedAt: number | null;
  customerName: string | null;
  routeFileId: number | null;
  excessFileId: number | null;
  routeEnd: number | null;
  excessEnd: number | null;
  finishedLabel: string | null;
  error: string | null;
}

const SYNC_INTERVAL_MS = 30 * 60 * 1000;
const LIVE_REFRESH_MS = 40_000;
const LOCK_KEY = "sync/lock.json";
/** Uma rodada que ficou "executando" há mais que isso morreu no meio. */
const STALE_RUNNING_MS = 10 * 60_000;

let running = false;
let schedulerStarted = false;
let lastLiveRefreshAt = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function configured() {
  return Boolean(Bun.env.TRACKCEO_ACCOUNT && Bun.env.TRACKCEO_PASSWORD);
}

function idleStatus(): TrackceoSyncStatus {
  return {
    configured: configured(),
    running: false,
    state: "idle",
    message: configured()
      ? "Aguardando a próxima atualização do histórico."
      : "Conta Trackceo não configurada.",
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
    customerName: null,
    routeFileId: null,
    excessFileId: null,
    routeEnd: null,
    excessEnd: null,
    finishedLabel: null,
    error: null
  };
}

export async function readTrackceoSyncStatus(): Promise<TrackceoSyncStatus> {
  const stored = await readStatus<Partial<TrackceoSyncStatus>>();
  if (!stored) return idleStatus();
  const fresh = Date.now() - (stored.updatedAt ?? stored.startedAt ?? 0) < STALE_RUNNING_MS;
  return {
    ...idleStatus(),
    ...stored,
    configured: configured(),
    // Local: só vale o processo em curso. Vercel: a rodada grava `running` e a idade dela.
    running: onVercel ? Boolean(stored.running) && fresh : running
  };
}

function shortDay(day: string) {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

function nowLabel() {
  const parts = new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Fortaleza"
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")}/${get("month")} ${get("hour")}:${get("minute")}`;
}

function progressWriter() {
  let lastWrite = 0;
  return (progress: HistorySyncProgress) => {
    const now = Date.now();
    if (now - lastWrite < 4000 && progress.vehiclesDone < progress.vehiclesTotal) return;
    lastWrite = now;
    void writeStatus({
      message: `Histórico pela API · ${shortDay(progress.day ?? "")} (${progress.daysDone + 1}/${progress.daysTotal}) · ${progress.vehiclesDone}/${progress.vehiclesTotal} veículos`,
      updatedAt: now
    });
  };
}

async function finishStatus(interrupted: boolean) {
  const incomplete = (await pendingHistoryDays()).length;
  await writeStatus({
    // Rodada interrompida pelo tempo: o que faltar continua na próxima (cron).
    running: false,
    state: incomplete && !interrupted ? "error" : incomplete ? "running" : "ok",
    message: incomplete
      ? interrupted
        ? `Histórico em andamento: faltam ${incomplete} dia(s).`
        : `Histórico incompleto: ${incomplete} dia(s) pendentes, nova tentativa em breve.`
      : "Histórico atualizado pela API",
    finishedAt: Date.now(),
    updatedAt: Date.now(),
    finishedLabel: nowLabel(),
    error: incomplete && !interrupted ? "Alguns veículos não responderam." : null
  });
}

// ---------------------------------------------------------------------------
// Modo local: processo contínuo
// ---------------------------------------------------------------------------

/** Atualiza o histórico de percursos e excesso de velocidade direto da Open API. */
export async function startTrackceoSync(reason: "boot" | "interval" | "manual" = "manual") {
  if (!configured()) return readTrackceoSyncStatus();
  if (onVercel) {
    // Sem processo contínuo: o botão pede uma rodada curta; o resto fica por conta do cron.
    if (reason === "manual") await runSyncSlice(20_000);
    return readTrackceoSyncStatus();
  }
  if (running) return readTrackceoSyncStatus();

  const pending = await pendingHistoryDays();
  if (!pending.length && reason !== "manual") return readTrackceoSyncStatus();

  running = true;
  await writeStatus({
    configured: true,
    running: true,
    state: "running",
    message: pending.length
      ? `Montando histórico pela API (${pending.length} dia${pending.length > 1 ? "s" : ""})`
      : "Conferindo o histórico pela API",
    startedAt: Date.now(),
    error: null
  });

  void syncHistory({ onProgress: progressWriter() })
    .then(() => finishStatus(false))
    .catch(async (error: unknown) => {
      const detail = (error instanceof Error ? error.message : "Falha ao atualizar o histórico.").slice(0, 180);
      await writeStatus({ running: false, state: "error", message: detail, finishedAt: Date.now(), error: detail });
    })
    .finally(() => {
      running = false;
    });

  return readTrackceoSyncStatus();
}

export function startTrackceoScheduler() {
  if (schedulerStarted || !configured() || onVercel) return;
  schedulerStarted = true;
  // Aquece lista de aparelhos e quilometragem dos dias do histórico (usadas nas distâncias).
  void warmTrackceo()
    .then(() => ensureMileageDays(historyTargetDays()))
    .catch(() => undefined);
  void startTrackceoSync("boot");
  setInterval(() => {
    void startTrackceoSync("interval");
  }, SYNC_INTERVAL_MS);
}

// ---------------------------------------------------------------------------
// Vercel: rodadas curtas disparadas pelo cron
// ---------------------------------------------------------------------------

async function acquireLock(ttlMs: number) {
  const current = await getJson<{ id: string; until: number }>(LOCK_KEY);
  if (current && current.until > Date.now()) return null;
  const id = crypto.randomUUID();
  await putJson(LOCK_KEY, { id, until: Date.now() + ttlMs });
  await sleep(300);
  const check = await getJson<{ id: string }>(LOCK_KEY);
  return check?.id === id ? id : null;
}

async function releaseLock(id: string) {
  const current = await getJson<{ id: string }>(LOCK_KEY);
  if (current?.id === id) await putJson(LOCK_KEY, { id, until: 0 });
}

async function refreshLiveIfDue() {
  if (Date.now() - lastLiveRefreshAt < LIVE_REFRESH_MS) return;
  lastLiveRefreshAt = Date.now();
  try {
    await refreshLiveDashboard();
  } catch {
    // Sem posição agora: tenta de novo na próxima volta.
  }
}

export interface SyncSliceResult {
  skipped?: string;
  interrupted?: boolean;
  vehicles?: number;
  pendingDays?: number;
}

/**
 * Uma rodada de trabalho dentro do tempo dado: atualiza a posição ao vivo, a quilometragem e
 * continua a montagem do histórico de onde parou. Uma trava impede duas rodadas ao mesmo tempo.
 */
export async function runSyncSlice(budgetMs: number): Promise<SyncSliceResult> {
  if (!configured()) return { skipped: "Conta Trackceo não configurada." };
  const lock = await acquireLock(budgetMs + 60_000);
  if (!lock) return { skipped: "Outra rodada em andamento." };

  const deadlineAt = Date.now() + budgetMs;
  try {
    return await asApiOwner(async () => {
      lastLiveRefreshAt = 0;
      await refreshLiveIfDue();
      await ensureMileageDays(historyTargetDays());
      // Até metade da rodada para o km de hoje; o resto continua com o histórico.
      try {
        await refreshTodayKm(await getLiveDashboard(), {
          deadlineAt: Math.min(deadlineAt, Date.now() + budgetMs / 2),
          onTick: refreshLiveIfDue
        });
      } catch {
        // Sem posição ao vivo agora: tenta na próxima rodada.
      }

      const pending = await pendingHistoryDays();
      if (!pending.length) {
        await finishStatus(false);
        return { pendingDays: 0 };
      }
      await writeStatus({
        configured: true,
        running: true,
        state: "running",
        message: `Montando histórico pela API (${pending.length} dia${pending.length > 1 ? "s" : ""})`,
        startedAt: Date.now(),
        updatedAt: Date.now(),
        error: null
      });
      const result = await syncHistory({
        onProgress: progressWriter(),
        deadlineAt,
        onTick: refreshLiveIfDue
      });
      await finishStatus(result.interrupted);
      return {
        interrupted: result.interrupted,
        vehicles: result.vehicles,
        pendingDays: (await pendingHistoryDays()).length
      };
    });
  } catch (error) {
    const detail = (error instanceof Error ? error.message : "Falha na rodada.").slice(0, 180);
    await writeStatus({ running: false, state: "error", message: detail, finishedAt: Date.now(), error: detail });
    throw error;
  } finally {
    await releaseLock(lock);
  }
}
