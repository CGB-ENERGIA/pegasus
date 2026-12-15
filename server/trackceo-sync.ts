import { resolve } from "node:path";
import { pendingHistoryDays, syncHistory, writeStatus, type HistorySyncProgress } from "./history";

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

const statusPath = resolve(import.meta.dir, "../data/sync/trackceo-status.json");
const SYNC_INTERVAL_MS = 30 * 60 * 1000;

let running = false;
let schedulerStarted = false;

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
  const file = Bun.file(statusPath);
  if (!(await file.exists())) return idleStatus();
  try {
    const stored = (await file.json()) as Partial<TrackceoSyncStatus>;
    return {
      ...idleStatus(),
      ...stored,
      configured: configured(),
      running
    };
  } catch {
    return idleStatus();
  }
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

/** Atualiza o histórico de percursos e excesso de velocidade direto da Open API. */
export async function startTrackceoSync(reason: "boot" | "interval" | "manual" = "manual") {
  if (!configured()) return readTrackceoSyncStatus();
  if (running) return readTrackceoSyncStatus();

  const pending = pendingHistoryDays();
  if (!pending.length && reason !== "manual") return readTrackceoSyncStatus();

  running = true;
  const startedAt = Date.now();
  writeStatus({
    configured: true,
    running: true,
    state: "running",
    message: pending.length
      ? `Montando histórico pela API (${pending.length} dia${pending.length > 1 ? "s" : ""})`
      : "Conferindo o histórico pela API",
    startedAt,
    error: null
  });

  let lastWrite = 0;
  const onProgress = (progress: HistorySyncProgress) => {
    const now = Date.now();
    if (now - lastWrite < 4000 && progress.vehiclesDone < progress.vehiclesTotal) return;
    lastWrite = now;
    writeStatus({
      message: `Histórico pela API · ${shortDay(progress.day ?? "")} (${progress.daysDone + 1}/${progress.daysTotal}) · ${progress.vehiclesDone}/${progress.vehiclesTotal} veículos`,
      updatedAt: now
    });
  };

  void syncHistory(onProgress)
    .then(() => {
      const incomplete = pendingHistoryDays().length;
      writeStatus({
        running: false,
        state: incomplete ? "error" : "ok",
        message: incomplete
          ? `Histórico incompleto: ${incomplete} dia(s) pendentes, nova tentativa em breve.`
          : "Histórico atualizado pela API",
        finishedAt: Date.now(),
        updatedAt: Date.now(),
        finishedLabel: nowLabel(),
        error: incomplete ? "Alguns veículos não responderam." : null
      });
    })
    .catch((error: unknown) => {
      const detail = (error instanceof Error ? error.message : "Falha ao atualizar o histórico.").slice(0, 180);
      writeStatus({
        running: false,
        state: "error",
        message: detail,
        finishedAt: Date.now(),
        error: detail
      });
    })
    .finally(() => {
      running = false;
    });

  return readTrackceoSyncStatus();
}

export function startTrackceoScheduler() {
  if (schedulerStarted || !configured()) return;
  schedulerStarted = true;
  void startTrackceoSync("boot");
  setInterval(() => {
    void startTrackceoSync("interval");
  }, SYNC_INTERVAL_MS);
}
