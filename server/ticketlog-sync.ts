import { resolve } from "node:path";
import { fuelApiConfig, readFuelIndex, readFuelState, syncFuelApi, type FuelApiIndex, type FuelApiState } from "./fuel-api";
import { forgetFuelVersions } from "./fuel-refills";
import { onVercel } from "./storage";

export interface TicketlogSyncStatus {
  configured: boolean;
  needsAccess: boolean;
  needsOtp: boolean;
  running: boolean;
  state: "idle" | "running" | "otp" | "ok" | "error";
  message: string;
  startedAt: number | null;
  finishedAt: number | null;
  updatedAt: number | null;
  finishedLabel: string | null;
  transactions: number | null;
  lastStamp: string | null;
  error: string | null;
  /** Sem o robô (ex.: Vercel): os abastecimentos entram por envio de arquivo. */
  manualUpload?: boolean;
  /** Muda quando algum abastecimento guardado muda. */
  revision?: string;
}

/** Falha mais curta que isto não vira aviso: a próxima rodada costuma resolver. */
const API_GRACE_MS = 30 * 60_000;
const apiClock = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** O estado da leitura pela API da Ticket Log, no formato que a tela já conhece. */
export function apiStatus(state: FuelApiState | null, index: FuelApiIndex | null, now = Date.now()): TicketlogSyncStatus {
  const days = Object.values(index?.days ?? {});
  const failing = state?.error && now - (state.okAt ?? 0) > API_GRACE_MS ? state.error : null;
  return {
    configured: true,
    needsAccess: false,
    needsOtp: false,
    running: false,
    state: failing ? "error" : state?.okAt ? "ok" : "idle",
    message: failing ?? (state?.okAt ? "Abastecimentos em dia." : "Aguardando a primeira leitura da Ticket Log."),
    startedAt: state?.ranAt || null,
    finishedAt: state?.okAt ?? null,
    updatedAt: state?.okAt ?? null,
    finishedLabel: state?.okAt ? apiClock.format(state.okAt).replace(",", "") : null,
    transactions: days.reduce((sum, { count }) => sum + count, 0),
    lastStamp: null,
    error: failing,
    revision: String(Math.max(0, ...days.map(({ rev }) => rev)))
  };
}

function unavailableStatus(): TicketlogSyncStatus {
  return {
    configured: false,
    needsAccess: false,
    needsOtp: false,
    running: false,
    state: "idle",
    message: "Sou Log automático indisponível aqui: envie o arquivo de abastecimentos.",
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
    finishedLabel: null,
    transactions: null,
    lastStamp: null,
    error: null,
    manualUpload: true
  };
}

const statusPath = resolve(import.meta.dir, "../data/sync/ticketlog-status.json");
const otpPath = resolve(import.meta.dir, "../data/sync/ticketlog-otp.json");
const accessPath = resolve(import.meta.dir, "../data/sync/ticketlog-access.json");
const portalScript = resolve(import.meta.dir, "ticketlog-portal.mjs");
const SYNC_INTERVAL_MS = 30 * 60 * 1000;

let running = false;
let schedulerStarted = false;

async function readAccessFile() {
  const file = Bun.file(accessPath);
  if (!(await file.exists())) return null;
  try {
    const stored = (await file.json()) as { user?: string; password?: string };
    if (stored.user && stored.password) return stored;
  } catch {
    return null;
  }
  return null;
}

let sessionCache = { at: 0, open: false };

async function chromeSessionOpen() {
  if (process.platform !== "win32") return false;
  if (Date.now() - sessionCache.at < 15_000) return sessionCache.open;
  const child = Bun.spawn(
    [
      "powershell",
      "-NoProfile",
      "-Command",
      "Add-Type -AssemblyName UIAutomationClient; $root=[System.Windows.Automation.AutomationElement]::RootElement; $wins=$root.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition); for($i=0;$i -lt $wins.Count;$i++){ if($wins.Item($i).Current.Name -like '*Sou Log*'){ exit 0 } }; exit 2"
    ],
    { stdout: "ignore", stderr: "ignore" }
  );
  const open = (await child.exited) === 0;
  sessionCache = { at: Date.now(), open };
  return open;
}

async function configured() {
  if (Bun.env.TICKETLOG_USER && Bun.env.TICKETLOG_PASSWORD) return true;
  if (await readAccessFile()) return true;
  return chromeSessionOpen();
}

async function idleStatus(): Promise<TicketlogSyncStatus> {
  const ready = await configured();
  const session = ready ? await chromeSessionOpen() : false;
  return {
    configured: ready,
    needsAccess: !ready,
    needsOtp: false,
    running: false,
    state: "idle",
    message: ready
      ? session
        ? "A sessão aberta do Sou Log neste computador será usada."
        : "Aguardando a próxima atualização dos abastecimentos."
      : "Abra o Sou Log+ já conectado, ou informe o acesso, para atualizar os abastecimentos.",
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
    finishedLabel: null,
    transactions: null,
    lastStamp: null,
    error: null
  };
}

export async function readTicketlogSyncStatus(): Promise<TicketlogSyncStatus> {
  if (fuelApiConfig()) return apiStatus(await readFuelState().catch(() => null), await readFuelIndex().catch(() => null));
  if (onVercel) return unavailableStatus();
  const file = Bun.file(statusPath);
  const base = await idleStatus();
  if (!(await file.exists())) return base;
  try {
    const stored = (await file.json()) as Partial<TicketlogSyncStatus>;
    const needsOtp = Boolean(stored.needsOtp || stored.state === "otp");
    const staleAccessMessage = Boolean(stored.message?.includes("Informe o acesso"));
    return {
      ...base,
      ...stored,
      configured: base.configured,
      needsAccess: !base.configured,
      needsOtp,
      message: base.configured && staleAccessMessage ? base.message : stored.message ?? base.message,
      running: running || Boolean(stored.running) || needsOtp
    };
  } catch {
    return base;
  }
}

export async function saveTicketlogAccess(user: string, password: string) {
  if (onVercel) throw new Error("O acesso ao Sou Log não é guardado aqui: envie o arquivo de abastecimentos.");
  const cleanUser = user.trim();
  if (!cleanUser || !password) {
    throw new Error("Informe o e-mail ou CPF e a senha do Sou Log.");
  }
  await Bun.write(accessPath, JSON.stringify({ user: cleanUser, password }));
  return startTicketlogSync("manual");
}

export async function submitTicketlogOtp(code: string) {
  if (onVercel) throw new Error("O Sou Log automático não roda aqui.");
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{4,8}$/.test(clean)) {
    throw new Error("Informe o código numérico do Sou Log.");
  }
  const status = await readTicketlogSyncStatus();
  if (!status.needsOtp && status.state !== "otp") {
    throw new Error("O Sou Log não está pedindo código agora.");
  }
  await Bun.write(otpPath, JSON.stringify({ code: clean, submittedAt: Date.now() }));
  return readTicketlogSyncStatus();
}

export async function startTicketlogSync(reason: "boot" | "interval" | "manual" = "manual") {
  if (fuelApiConfig()) {
    await syncFuelApi({ force: reason === "manual" }).catch((error) => console.warn(`Ticket Log: ${error instanceof Error ? error.message : "falha na consulta"}`));
    forgetFuelVersions();
    return readTicketlogSyncStatus();
  }
  if (onVercel) return unavailableStatus();
  if (!(await configured())) return readTicketlogSyncStatus();
  if (running) return readTicketlogSyncStatus();

  running = true;
  await Bun.write(
    statusPath,
    JSON.stringify(
      {
        ...(await readTicketlogSyncStatus()),
        configured: true,
        needsAccess: false,
        needsOtp: false,
        running: true,
        state: "running",
        message:
          reason === "manual"
            ? "Atualizando abastecimentos do Sou Log"
            : "Atualização automática dos abastecimentos",
        startedAt: Date.now(),
        error: null
      },
      null,
      2
    )
  );

  const child = Bun.spawn(["node", portalScript], {
    cwd: resolve(import.meta.dir, ".."),
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env }
  });

  void (async () => {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited
    ]);
    running = false;
    const status = await readTicketlogSyncStatus();
    if (exitCode !== 0 && status.state !== "error") {
      const detail =
        (stderr || stdout).trim().split(/\r?\n/).at(-1) || "Falha ao atualizar o Sou Log.";
      await Bun.write(
        statusPath,
        JSON.stringify(
          {
            ...status,
            running: false,
            needsOtp: false,
            state: "error",
            message: detail.slice(0, 180),
            finishedAt: Date.now(),
            error: detail.slice(0, 180)
          },
          null,
          2
        )
      );
    } else if (status.running || status.needsOtp) {
      await Bun.write(
        statusPath,
        JSON.stringify({ ...status, running: false, needsOtp: false }, null, 2)
      );
    }
  })();

  return readTicketlogSyncStatus();
}

export function startTicketlogScheduler() {
  if (schedulerStarted || onVercel) return;
  schedulerStarted = true;
  void (async () => {
    // Pela API é uma consulta leve; o robô abre um navegador e roda menos.
    const api = fuelApiConfig() !== null;
    if (api || (await configured())) void startTicketlogSync("boot");
    setInterval(() => {
      void startTicketlogSync("interval");
    }, api ? 10 * 60_000 : SYNC_INTERVAL_MS);
  })();
}
