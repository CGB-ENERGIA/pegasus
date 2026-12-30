import type { FuelRefill } from "./fuel-refills";
import { createDayFiles } from "./day-files";
import { mapPool } from "./pool";
import { store as defaultStore, type Store } from "./storage";

/**
 * Abastecimentos do cartão pela API da Ticket Log (a mesma origem do Sou Log). Ela só responde um dia por consulta.
 * O que chega é guardado em um arquivo por mês; o índice diz quando cada dia mudou pela última vez, para as telas só
 * relerem o que mudou. O número do cartão não é guardado.
 */
const API_URL = "https://srv1.ticketlog.com.br/ticketlog-servicos/ebs/transacaoVeiculo/search";
/** O cartão de combustível. */
const CARD_TYPE = 4;
/** O primeiro dia que a planilha não tem inteiro. */
const FIRST_DAY = "2026-12-14";

const INDEX_KEY = "fuel/index.json";
const STATE_KEY = "sync/fuel-api.json";
const monthKey = (month: string) => `fuel/${month}.json`;

const MIN = 60_000;
const DAY = 86_400_000;
const BRT = 3 * 60 * MIN;
/** O cron roda a cada minuto e pode adiantar uns segundos. */
const EVERY = 10 * MIN - 10_000;
/** Cancelamento e lançamento atrasado ainda mudam um dia por uma semana. */
const SETTLES_AFTER = 7 * DAY;
const MAX_DAYS = 8;
const AT_ONCE = 4;
/** Um dia com pelo menos isto não fica vazio de uma hora para outra. */
const FULL_DAY = 10;

export interface FuelApiConfig {
  token: string;
  client: number;
}

export interface FuelApiIndex {
  /** `rev`: quando o conteúdo do dia mudou. */
  days: Record<string, { rev: number; count: number }>;
}

export interface FuelApiState {
  ranAt: number;
  /** Última rodada em que tudo respondeu. */
  okAt: number | null;
  error: string | null;
  /** Quando cada dia foi lido por último. */
  read: Record<string, number>;
}

type MonthFile = Record<string, FuelRefill[]>;
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export function fuelApiConfig(env: Record<string, string | undefined> = process.env): FuelApiConfig | null {
  const token = (env.TICKETLOG_API_TOKEN ?? "").trim().replace(/^Basic\s+/i, "");
  const client = Number(env.TICKETLOG_API_CLIENT);
  return token && Number.isInteger(client) && client > 0 ? { token, client } : null;
}

const text = (value: unknown) => {
  const clean = String(value ?? "").replace(/\s+/g, " ").trim();
  return !clean || /^N\/?D$/i.test(clean) ? null : clean;
};
const amount = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

export function toRefill(row: Record<string, unknown>): FuelRefill | null {
  const plate = String(row.placa ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const stamp = String(row.dataTransacao ?? "");
  const timestamp = /^\d{4}-\d{2}-\d{2}T/.test(stamp) ? Date.parse(`${stamp.slice(0, 19)}-03:00`) : NaN;
  if (!plate || !Number.isFinite(timestamp)) return null;
  return {
    id: text(row.codigoTransacao) ?? `${plate}-${timestamp}`,
    plate,
    timestamp,
    day: stamp.slice(0, 10),
    liters: amount(row.litros) ?? 0,
    pricePerLiter: amount(row.valorLitro),
    totalValue: amount(row.valorTransacao),
    fuelType: text(row.tipoCombustivel) ?? "Combustível",
    // "(I)" marca o posto interno; a planilha não traz, e o mesmo posto teria dois nomes.
    stationName: text(row.nomeReduzidoEstabelecimento)?.replace(/\s*\(I\)$/, "") ?? "Posto",
    stationCode: text(row.codigoEstabelecimento),
    city: text(row.nomeCidade),
    state: text(row.uf),
    address: null,
    driver: text(row.nomeMotorista),
    odometer: amount(row.quilometragem)
  };
}

export async function fetchFuelDay(day: string, { token, client }: FuelApiConfig, fetcher: Fetcher = fetch): Promise<FuelRefill[]> {
  const response = await fetcher(API_URL, {
    method: "POST",
    headers: { Authorization: `Basic ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      codigoCliente: client, codigoTipoCartao: CARD_TYPE, dataTransacaoInicial: `${day}T00:00:00`, dataTransacaoFinal: `${day}T23:59:59`, considerarTransacao: "T", ordem: "T"
    }),
    signal: AbortSignal.timeout(30_000)
  }).catch(() => {
    throw new Error("A Ticket Log não respondeu.");
  });
  const body = await response.text();
  if (response.status === 401 || response.status === 403 || /Credential|Unauthorized/i.test(body.slice(0, 500))) throw new Error("A Ticket Log não aceitou o acesso. Confira o token.");
  let payload: { sucesso?: boolean; mensagem?: string; transacoes?: Array<Record<string, unknown>> };
  try {
    payload = JSON.parse(body);
  } catch {
    throw new Error("A Ticket Log respondeu algo que não dá para ler.");
  }
  if (!response.ok || payload.sucesso !== true) {
    const reason = String(payload.mensagem ?? "").split("\n")[0].replace(/_/g, " ").trim();
    throw new Error(`A Ticket Log recusou a consulta${reason ? `: ${reason}` : ""}.`);
  }
  return (payload.transacoes ?? []).flatMap((row) => toRefill(row) ?? []).sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id));
}

const dayOf = (time: number) => new Date(time - BRT).toISOString().slice(0, 10);
const endOf = (day: string) => Date.parse(`${day}T00:00:00-03:00`) + DAY;

/** Os dias a consultar agora: hoje e ontem, os que nunca foram lidos e, uma vez por dia, os da última semana. */
export function dueDays(read: Record<string, number>, now: number): string[] {
  const fresh: string[] = [];
  const missing: string[] = [];
  const stale: string[] = [];
  for (let time = now; dayOf(time) >= FIRST_DAY; time -= DAY) {
    const day = dayOf(time);
    const last = read[day];
    if (fresh.length < 2) fresh.push(day);
    else if (last === undefined) missing.push(day);
    else if (now - endOf(day) < SETTLES_AFTER ? now - last >= DAY : last < endOf(day)) stale.push(day);
  }
  return [...fresh, ...missing, ...stale].slice(0, MAX_DAYS);
}

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
/** Falha de leitura é erro, e não "arquivo vazio": gravar por cima perderia o que já está guardado. */
async function readJson<T>(store: Store, key: string): Promise<T | null> {
  const bytes = await store.getBytes(key);
  return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as T) : null;
}

export interface FuelSyncResult {
  skipped?: string;
  days?: number;
  changed?: number;
  error?: string;
}

interface SyncDeps {
  config?: FuelApiConfig | null;
  store?: Store;
  fetcher?: Fetcher;
  now?: () => number;
  /** Pedido do usuário: não espera os 10 minutos. */
  force?: boolean;
}

export async function syncFuelApi({ config = fuelApiConfig(), store = defaultStore, fetcher = fetch, now = Date.now, force = false }: SyncDeps = {}): Promise<FuelSyncResult> {
  if (!config) return { skipped: "sem token" };
  const time = now();
  const state = (await readJson<FuelApiState>(store, STATE_KEY)) ?? { ranAt: 0, okAt: null, error: null, read: {} };
  if (time - state.ranAt < (force ? 30_000 : EVERY)) return { skipped: "recente" };

  let error: string | null = null;
  const answers = await mapPool(dueDays(state.read, time), AT_ONCE, async (day) => {
    try {
      return { day, refills: await fetchFuelDay(day, config, fetcher) };
    } catch (reason) {
      error ??= reason instanceof Error ? reason.message : "A Ticket Log não respondeu.";
      return null;
    }
  });

  const read = { ...state.read };
  const index = (await readJson<FuelApiIndex>(store, INDEX_KEY)) ?? { days: {} };
  const months = new Map<string, { file: MonthFile; changed: boolean }>();
  let changed = 0;
  let days = 0;
  for (const answer of answers) {
    if (!answer) continue;
    const { day, refills } = answer;
    const month = day.slice(0, 7);
    if (!months.has(month)) months.set(month, { file: (await readJson<MonthFile>(store, monthKey(month))) ?? {}, changed: false });
    const kept = months.get(month)!;
    const before = kept.file[day];
    if (!refills.length && (before?.length ?? 0) >= FULL_DAY) {
      error ??= "A Ticket Log respondeu sem nenhum abastecimento num dia que já tinha.";
      continue;
    }
    days += 1;
    read[day] = time;
    if (index.days[day] && JSON.stringify(before) === JSON.stringify(refills)) continue;
    kept.file[day] = refills;
    kept.changed = true;
    index.days[day] = { rev: time, count: refills.length };
    changed += 1;
  }
  // O índice vem depois dos meses: quem lê nunca vê uma versão nova apontando para o arquivo antigo.
  for (const [month, { file, changed: write }] of months) if (write) await store.putBytes(monthKey(month), encode(file), "application/json");
  if (changed) await store.putBytes(INDEX_KEY, encode(index), "application/json");
  await store.putBytes(STATE_KEY, encode({ ranAt: time, okAt: error ? state.okAt : time, error, read } satisfies FuelApiState), "application/json");
  return { days, changed, ...(error ? { error } : {}) };
}

export const readFuelIndex = (store: Store = defaultStore) => readJson<FuelApiIndex>(store, INDEX_KEY);
export const readFuelState = (store: Store = defaultStore) => readJson<FuelApiState>(store, STATE_KEY);

/** Os meses guardados, relendo só os que mudaram. */
export function createFuelMonths(store: Store) {
  const files = createDayFiles<MonthFile>(async (key) => {
    const file = await readJson<MonthFile>(store, key);
    if (!file) throw new Error(`Falta ${key}`);
    return file;
  });
  return async (index: FuelApiIndex | null): Promise<Map<string, FuelRefill[]>> => {
    const revs = new Map<string, number>();
    for (const [day, { rev }] of Object.entries(index?.days ?? {})) revs.set(day.slice(0, 7), Math.max(rev, revs.get(day.slice(0, 7)) ?? 0));
    const { files: months, missing } = await files([...revs].map(([month, rev]) => ({ key: monthKey(month), etag: String(rev) })));
    if (missing.length) throw new Error("Não foi possível ler todos os abastecimentos guardados.");
    return new Map(months.flatMap((month) => Object.entries(month ?? {})));
  };
}

/** Tudo o que veio da API, por dia. */
export const readFuelApi = async (store: Store = defaultStore) => createFuelMonths(store)(await readFuelIndex(store));
