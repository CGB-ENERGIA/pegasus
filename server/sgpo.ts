import { placeCenter } from "../src/map/place-name";
import { createHash } from "node:crypto";
import type { DayPlan, PlannedWork, TeamPlan } from "../src/types";
import { distanceMeters } from "../src/map/fuel";
import { nameParts, normalizeKey } from "./keys";
import { createSharedRead } from "./shared-read";
import { store as defaultStore, type Store } from "./storage";

/**
 * Programações das equipes no SGPO (somente leitura).
 * O endereço e o token ficam só no servidor (`SGPO_URL`, `SGPO_TOKEN`) e nunca entram em resposta,
 * mensagem de erro ou log.
 */

export interface SgpoPonto {
  latitude: number;
  longitude: number;
}

export interface SgpoProgramacao {
  id: number;
  data: string;
  horario: string | null;
  periodo: string | null;
  status: string;
  tipo: string | null;
  categoria: string | null;
  equipe: string;
  pep: string | null;
  nota: string | null;
  municipio: string | null;
  alimentador: string | null;
  localizacao: (SgpoPonto & { origem: string }) | null;
  pgs: Array<SgpoPonto & { codigo: string }>;
  reprogramadaParaId: number | null;
  atualizadoEm: string;
  /** Texto do campo SI; ausente quando a API não informa (≠ null, que é "sem SI"). */
  si?: string | null;
  siRejeitada?: boolean;
  siAMarcar?: boolean;
}

/** Tira espaços, quebras de linha e crases/aspas que vêm junto quando o valor é copiado de um texto. */
function cleanSetting(value: string | undefined) {
  return (value ?? "").trim().replace(/^[`'"\s]+|[`'"\s]+$/g, "");
}

function settings(deps: { url?: string; token?: string } = {}) {
  return {
    url: cleanSetting(deps.url ?? process.env.SGPO_URL),
    token: cleanSetting(deps.token ?? process.env.SGPO_TOKEN)
  };
}

export function isSgpoConfigured() {
  const { url, token } = settings();
  return Boolean(url && token);
}

/** Fora das rotas: cancelada, a cancelar e a antiga de uma reprogramação. */
const INACTIVE_STATUS = new Set(["CANCELADA", "CANCELAR", "REPROGRAMAR"]);

export function isActiveStatus(status: string) {
  return !INACTIVE_STATUS.has(status.trim().toUpperCase());
}

// ---------------------------------------------------------------------------
// Normalização da resposta
// ---------------------------------------------------------------------------

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return typeof value === "number" ? String(value) : null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Coordenada utilizável: dentro dos limites e não a "ilha nula" 0,0 (aparelho sem posição). */
function validPoint(latitude: number | null, longitude: number | null): SgpoPonto | null {
  if (latitude === null || longitude === null) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  if (latitude === 0 && longitude === 0) return null;
  return { latitude, longitude };
}

function parseOne(raw: unknown): SgpoProgramacao | null {
  const item = record(raw);
  if (!item) return null;

  const id = finiteNumber(item.id);
  const data = text(item.data);
  const equipe = text(item.equipe);
  if (id === null || !Number.isInteger(id) || id <= 0) return null;
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return null;
  if (!equipe) return null;

  const place = record(item.localizacao);
  const point = place ? validPoint(finiteNumber(place.latitude), finiteNumber(place.longitude)) : null;

  const pgs: SgpoProgramacao["pgs"] = [];
  if (Array.isArray(item.pgs)) {
    for (const entry of item.pgs) {
      const pg = record(entry);
      const ponto = pg ? validPoint(finiteNumber(pg.latitude), finiteNumber(pg.longitude)) : null;
      if (pg && ponto) pgs.push({ codigo: text(pg.codigo) ?? "", ...ponto });
    }
  }

  const time = text(item.horario);
  const reprogrammed = finiteNumber(item.reprogramada_para_id);

  return {
    id,
    data,
    horario: time && /^\d{2}:\d{2}/.test(time) ? time.slice(0, 5) : null,
    periodo: text(item.periodo),
    status: (text(item.status) ?? "PROGRAMADA").toUpperCase(),
    tipo: text(item.tipo),
    categoria: text(item.categoria),
    equipe,
    pep: text(item.pep),
    nota: text(item.nota),
    municipio: text(item.municipio),
    alimentador: text(item.alimentador),
    localizacao: point && place ? { ...point, origem: text(place.origem) ?? "obra" } : null,
    pgs,
    reprogramadaParaId: reprogrammed !== null && Number.isInteger(reprogrammed) ? reprogrammed : null,
    atualizadoEm: text(item.atualizado_em) ?? "",
    ...("si" in item ? { si: text(item.si), siRejeitada: item.si_rejeitada === true, siAMarcar: item.si_a_marcar === true } : {})
  };
}

/** Converte o corpo da API (snake_case) para o formato do Pegasus, descartando o que não serve. */
export function parseProgramacoes(body: unknown): { items: SgpoProgramacao[]; truncated: boolean } {
  const root = record(body);
  const list = root && Array.isArray(root.programacoes) ? root.programacoes : [];
  const items: SgpoProgramacao[] = [];
  for (const raw of list) {
    const parsed = parseOne(raw);
    if (parsed) items.push(parsed);
  }
  return { items, truncated: root?.truncado === true };
}

// ---------------------------------------------------------------------------
// Consulta à API
// ---------------------------------------------------------------------------

export interface SgpoQuery {
  day?: string;
  from?: string;
  to?: string;
  team?: string;
  status?: string;
  changedSince?: string;
}

export interface SgpoDeps {
  fetchImpl?: typeof fetch;
  url?: string;
  token?: string;
}

const REQUEST_TIMEOUT_MS = 20_000;

export async function fetchProgramacoes(
  query: SgpoQuery,
  deps: SgpoDeps = {}
): Promise<{ items: SgpoProgramacao[]; truncated: boolean }> {
  const { url: base, token } = settings(deps);
  if (!base || !token) throw new Error("SGPO não configurado.");

  let url: URL;
  try {
    url = new URL(base);
  } catch {
    throw new Error("O endereço do SGPO (SGPO_URL) não é um endereço válido.");
  }
  const params: Array<[string, string | undefined]> = [
    ["data", query.day],
    ["de", query.from],
    ["ate", query.to],
    ["equipe", query.team],
    ["status", query.status],
    ["alteradas_desde", query.changedSince]
  ];
  for (const [name, value] of params) if (value) url.searchParams.set(name, value);

  let response: Response;
  try {
    response = await (deps.fetchImpl ?? fetch)(url.toString(), {
      headers: { "X-Integracao-Token": token, Accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch {
    // A mensagem original pode conter o endereço; não repassa.
    throw new Error("Não foi possível falar com o SGPO.");
  }

  if (response.status === 401) throw new Error("O SGPO recusou o token.");
  if (response.status === 429) throw new Error("O SGPO recusou por muitas chamadas; tentando de novo depois.");
  if (response.status === 503) throw new Error("A integração do SGPO está desativada.");
  if (!response.ok) throw new Error(`O SGPO respondeu HTTP ${response.status}.`);

  try {
    return parseProgramacoes(await response.json());
  } catch {
    throw new Error("O SGPO devolveu uma resposta inválida.");
  }
}

// ---------------------------------------------------------------------------
// Guarda por dia e sincronização incremental
// ---------------------------------------------------------------------------

export interface SgpoMeta {
  /** Instante (horário de Brasília, ISO) da última consulta bem-sucedida. */
  lastSyncAt: string | null;
  lastError: string | null;
  /** Quando a última consulta bem-sucedida terminou (ms). */
  updatedAt: number | null;
  /** Última vez que os dias guardados foram relidos e conferidos (ms); ausente no que foi guardado antes de as sobras serem retiradas. */
  fullSyncAt?: number | null;
  /** Impressão digital de cada dia guardado: sem mudança, o dia nem é lido. */
  days?: Record<string, string>;
}

interface DayFile {
  items: SgpoProgramacao[];
}

const META_KEY = "sgpo/meta.json";
const dayKey = (day: string) => `sgpo/${day}.json`;
/** A rotina roda de minuto em minuto: a folga evita que a consulta de 2 em 2 vire de 3 em 3. */
const MIN_INTERVAL_MS = 110_000;
/** De tempos em tempos o dia guardado é relido, para o caso de duas gravações terem se cruzado. */
const VERIFY_MS = 60 * 60_000;
const WINDOW_BEFORE = 7;
const WINDOW_AFTER = 7;
/** Dias passados refeitos uma única vez, para acertar o que ficou guardado antes de as sobras serem retiradas. */
const REPAIR_DAYS = 20;
const BRT_OFFSET_MS = 3 * 60 * 60_000;
const DAY_MS = 86_400_000;

/** Lê e deixa o erro passar: `null` só quando o arquivo não existe. */
async function readJsonStrict<T>(store: Store, key: string): Promise<T | null> {
  const bytes = await store.getBytes(key);
  return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as T) : null;
}

async function readJson<T>(store: Store, key: string): Promise<T | null> {
  try {
    return await readJsonStrict<T>(store, key);
  } catch {
    return null;
  }
}

async function writeJson(store: Store, key: string, value: unknown) {
  await store.putBytes(key, new TextEncoder().encode(JSON.stringify(value)), "application/json");
}

/** Data (AAAA-MM-DD) no horário de Brasília, `offsetDays` dias a partir de `now`. */
function brtDate(now: number, offsetDays = 0) {
  return new Date(now - BRT_OFFSET_MS + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

/** Instante em horário de Brasília com o deslocamento explícito, como o SGPO espera. */
function brtStamp(now: number) {
  return `${new Date(now - BRT_OFFSET_MS).toISOString().slice(0, 19)}-03:00`;
}

function stamp(value: string) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Junta por `id`; em empate vence a versão alterada por último. Devolve ordenado por `id`. */
export function upsertProgramacoes(existing: SgpoProgramacao[], incoming: SgpoProgramacao[]) {
  const byId = new Map<number, SgpoProgramacao>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) {
    const current = byId.get(item.id);
    if (!current || stamp(item.atualizadoEm) >= stamp(current.atualizadoEm)) byId.set(item.id, item);
  }
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** Dias guardados relidos no máximo a cada 20 s, uma vez só para todos: a tarefa agendada grava de 2 em 2 minutos. */
const recent = createSharedRead((key) => readJsonStrict<unknown>(defaultStore, key), 20_000);
/** Só para a referência de localização, que já valia por 10 minutos. */
const reference = createSharedRead((key) => readJsonStrict<unknown>(defaultStore, key), 10 * 60_000);
const sharedJson = <T>(source: typeof recent, key: string) => source.get(key).catch(() => null) as Promise<T | null>;

/** Com `strict`, falha de leitura vira erro em vez de dia vazio (para quem não pode confundir os dois). */
export async function readDayPlan(day: string, deps: { store?: Store; strict?: boolean } = {}) {
  const store = deps.store ?? defaultStore;
  const read = <T>(key: string) => (deps.strict ? readJsonStrict<T>(store, key) : deps.store ? readJson<T>(store, key) : sharedJson<T>(recent, key));
  const [file, meta] = await Promise.all([read<DayFile>(dayKey(day)), read<SgpoMeta>(META_KEY)]);
  return {
    items: file?.items ?? [],
    meta: meta ?? { lastSyncAt: null, lastError: null, updatedAt: null }
  };
}

// ---------------------------------------------------------------------------
// Localização suspeita
// ---------------------------------------------------------------------------

/** Além disso das outras obras do município, a coordenada é tratada como erro de cadastro. */
const SUSPECT_DISTANCE_M = 150_000;
/** Locais diferentes que o município precisa ter para servir de referência. */
const MIN_REFERENCE_PLACES = 4;

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

/**
 * Diz se a coordenada de uma obra está longe demais das outras obras do mesmo município ou, com poucas delas, da cidade.
 * Cada ponto conta uma vez: a mesma coordenada errada repetida em várias equipes não puxa a referência.
 */
export function suspectChecker(reference: SgpoProgramacao[]) {
  const places = new Map<string, Map<string, SgpoPonto>>();
  for (const item of reference) {
    if (!item.municipio || !item.localizacao) continue;
    const key = normalizeKey(item.municipio);
    const { latitude, longitude } = item.localizacao;
    const known = places.get(key) ?? new Map<string, SgpoPonto>();
    known.set(`${latitude.toFixed(3)},${longitude.toFixed(3)}`, { latitude, longitude });
    places.set(key, known);
  }
  const centers = new Map<string, SgpoPonto>();
  for (const [key, known] of places) {
    if (known.size < MIN_REFERENCE_PLACES) continue;
    const points = [...known.values()];
    centers.set(key, { latitude: median(points.map((p) => p.latitude)), longitude: median(points.map((p) => p.longitude)) });
  }
  return (item: SgpoProgramacao) => {
    if (!item.municipio || !item.localizacao) return false;
    // Município com poucas obras não serve de referência a si mesmo: vale o centro da cidade.
    const center = centers.get(normalizeKey(item.municipio)) ?? placeCenter(item.municipio);
    if (!center) return false;
    return distanceMeters(center.latitude, center.longitude, item.localizacao.latitude, item.localizacao.longitude) > SUSPECT_DISTANCE_M;
  };
}

const REFERENCE_DAYS_BEFORE = 20;
const REFERENCE_DAYS_AFTER = 7;
const REFERENCE_TTL_MS = 10 * 60_000;
const referenceCache = new Map<string, { at: number; items: Promise<SgpoProgramacao[]> }>();

/** Verificador montado com as obras guardadas em volta do dia pedido (relido a cada 10 min). */
export async function loadSuspectChecker(day: string, deps: { store?: Store } = {}) {
  const { store } = deps;
  let cached = referenceCache.get(day);
  if (!cached || Date.now() - cached.at > REFERENCE_TTL_MS) {
    const origin = Date.parse(`${day}T12:00:00Z`);
    const days = Array.from({ length: REFERENCE_DAYS_BEFORE + REFERENCE_DAYS_AFTER + 1 }, (_, index) =>
      new Date(origin + (index - REFERENCE_DAYS_BEFORE) * DAY_MS).toISOString().slice(0, 10)
    );
    cached = {
      at: Date.now(),
      items: Promise.all(days.map((each) => (store ? readJson<DayFile>(store, dayKey(each)) : sharedJson<DayFile>(reference, dayKey(each))))).then((files) =>
        files.flatMap((file) => file?.items ?? [])
      )
    };
    referenceCache.set(day, cached);
  }
  return suspectChecker(await cached.items);
}

export interface SyncOptions {
  now?: number;
  windowBefore?: number;
  windowAfter?: number;
  force?: boolean;
}

const fingerprint = (items: SgpoProgramacao[]) => createHash("sha1").update(JSON.stringify(items)).digest("hex");

/**
 * Atualiza os dias guardados. Cada consulta traz a janela inteira, e cada dia passa a ser exatamente o
 * que o SGPO devolveu: pedir só o que mudou (`alteradas_desde`) não mostra a obra apagada nem a que foi
 * para outra data. Só o dia diferente é gravado. Se o SGPO falhar, o que já estava guardado fica como
 * está e o erro (sem o token) é gravado.
 */
export async function syncSgpo(
  options: SyncOptions = {},
  deps: SgpoDeps & { store?: Store } = {}
): Promise<{ skipped?: string; fetched: number; days: number }> {
  const { url: configuredUrl, token: configuredToken } = settings(deps);
  if (!configuredUrl || !configuredToken) return { skipped: "SGPO não configurado.", fetched: 0, days: 0 };

  const store = deps.store ?? defaultStore;
  const now = options.now ?? Date.now();
  const meta: SgpoMeta = (await readJson<SgpoMeta>(store, META_KEY)) ?? {
    lastSyncAt: null,
    lastError: null,
    updatedAt: null
  };

  if (!options.force && meta.updatedAt && now - meta.updatedAt < MIN_INTERVAL_MS) {
    return { skipped: "Atualizado há pouco.", fetched: 0, days: 0 };
  }

  const verify = !meta.fullSyncAt || now - meta.fullSyncAt >= VERIFY_MS;
  const repair = Boolean(meta.lastSyncAt) && !meta.fullSyncAt;
  const before = repair ? REPAIR_DAYS : (options.windowBefore ?? WINDOW_BEFORE);
  const after = options.windowAfter ?? WINDOW_AFTER;
  const query: SgpoQuery = { from: brtDate(now, -before), to: brtDate(now, after) };

  try {
    const { items, truncated } = await fetchProgramacoes(query, deps);

    const byDay = new Map<string, SgpoProgramacao[]>();
    for (const item of items) byDay.set(item.data, [...(byDay.get(item.data) ?? []), item]);
    // Resposta cortada ou vazia não prova que uma obra saiu do dia.
    const complete = !truncated && items.length > 0;
    const days = complete ? Array.from({ length: before + after + 1 }, (_, index) => brtDate(now, index - before)) : [...byDay.keys()];
    const prints: Record<string, string> = {};
    await Promise.all(
      days.map(async (day) => {
        const fresh = upsertProgramacoes([], byDay.get(day) ?? []);
        if (complete) {
          prints[day] = fingerprint(fresh);
          if (!verify && meta.days?.[day] === prints[day]) return;
        }
        const stored = (await readJson<DayFile>(store, dayKey(day)))?.items ?? [];
        const next = complete ? fresh : upsertProgramacoes(stored, fresh);
        if (JSON.stringify(next) !== JSON.stringify(stored)) await writeJson(store, dayKey(day), { items: next } satisfies DayFile);
      })
    );

    await writeJson(store, META_KEY, {
      lastSyncAt: brtStamp(now),
      lastError: truncated ? "O SGPO truncou a resposta (mais de 5.000 resultados)." : null,
      updatedAt: options.now ?? Date.now(),
      fullSyncAt: complete && verify ? now : meta.fullSyncAt,
      days: prints
    } satisfies SgpoMeta);
    return { fetched: items.length, days: byDay.size };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao consultar o SGPO.";
    await writeJson(store, META_KEY, { ...meta, lastError: message } satisfies SgpoMeta);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Agrupar por equipe e casar com o veículo
// ---------------------------------------------------------------------------

/** No cadastro a equipe tem número (MA-STI-O007M); sem ele é um cargo ou uma situação (RESERVA, TÉCNICO DE OBRAS). */
const isTeamPrefix = (prefix: string | null | undefined) => /\d/.test(prefix ?? "");

/**
 * Liga cada prefixo de equipe ao veículo dela. Vale a equipe do cadastro do Pegasus; o nome do
 * rastreador, que não muda quando o veículo troca de equipe, só desempata dois veículos da mesma
 * equipe e serve a quem não tem equipe no cadastro: o prefixo como pedaço exato do nome ou, sem ele,
 * um único veículo cujo nome o contém. Na dúvida (dois candidatos, ou dois prefixos disputando o
 * mesmo veículo) o prefixo fica sem veículo, em vez de ligar errado.
 */
export function matchVehicles(prefixes: string[], vehicles: Array<{ id: string; name: string; prefix?: string | null }>) {
  const prepared = vehicles.map((vehicle) => ({
    id: vehicle.id,
    team: isTeamPrefix(vehicle.prefix) ? normalizeKey(vehicle.prefix!) : null,
    whole: normalizeKey(vehicle.name),
    parts: nameParts(vehicle.name)
  }));
  const result = new Map<string, string>();
  const taken = new Set<string>();

  /** Aplica uma regra a todos os prefixos de uma vez; veículo disputado por dois não fica com nenhum. */
  const claim = (wanted: string[], find: (key: string) => string | null) => {
    const claims = new Map<string, string[]>();
    for (const prefix of wanted) {
      const id = find(normalizeKey(prefix));
      if (id !== null) claims.set(id, [...(claims.get(id) ?? []), prefix]);
    }
    for (const [id, claimants] of claims) {
      taken.add(id);
      if (claimants.length === 1) result.set(claimants[0], id);
    }
  };
  const only = <T extends { id: string }>(found: T[]) => (found.length === 1 ? found[0].id : null);

  const known = prefixes.filter((prefix) => normalizeKey(prefix));
  claim(known, (key) => {
    const registered = prepared.filter((vehicle) => vehicle.team === key);
    if (registered.length < 2) return only(registered);
    const named = registered.filter((vehicle) => vehicle.parts.has(key));
    return only(named.length ? named : registered.filter((vehicle) => vehicle.whole.includes(key)));
  });

  // Daqui em diante, só equipes que o cadastro não liga a ninguém e veículos sem equipe nele.
  const loose = prepared.filter((vehicle) => vehicle.team === null);
  const unregistered = known.filter((prefix) => !prepared.some((vehicle) => vehicle.team === normalizeKey(prefix)));
  const exactly = (key: string) => loose.filter((vehicle) => vehicle.parts.has(key));
  claim(unregistered, (key) => only(exactly(key)));
  claim(
    unregistered.filter((prefix) => !exactly(normalizeKey(prefix)).length),
    (key) => only(loose.filter((vehicle) => !taken.has(vehicle.id) && vehicle.whole.includes(key)))
  );
  return result;
}

const STALE_AFTER_MS = 15 * 60_000;

function toWork(item: SgpoProgramacao, order: number, suspect: boolean): PlannedWork {
  return {
    ...(suspect ? { suspect } : {}),
    id: item.id,
    order,
    time: item.horario,
    status: item.status,
    kind: item.tipo,
    category: item.categoria,
    pep: item.pep,
    note: item.nota,
    city: item.municipio,
    period: item.periodo,
    feeder: item.alimentador,
    ...(item.si === undefined ? {} : { si: item.si, siRejected: item.siRejeitada === true, siPending: item.siAMarcar === true }),
    latitude: item.localizacao?.latitude ?? null,
    longitude: item.localizacao?.longitude ?? null,
    points: item.pgs.map((pg) => ({ code: pg.codigo, latitude: pg.latitude, longitude: pg.longitude }))
  };
}

/** Plano do dia: obras ativas por equipe, em ordem de horário, com o veículo de cada equipe. */
export function buildDayPlan(
  day: string,
  items: SgpoProgramacao[],
  vehicles: Array<{ id: string; name: string; prefix?: string | null }>,
  meta: SgpoMeta,
  now = Date.now(),
  isSuspect: (item: SgpoProgramacao) => boolean = () => false
): DayPlan {
  // Reprogramada (aponta para uma nova) e cancelada não entram na rota.
  const active = items.filter((item) => item.data === day && isActiveStatus(item.status) && item.reprogramadaParaId === null);

  const byTeam = new Map<string, SgpoProgramacao[]>();
  for (const item of active) byTeam.set(item.equipe, [...(byTeam.get(item.equipe) ?? []), item]);

  const prefixes = [...byTeam.keys()].sort((a, b) => a.localeCompare(b));
  const matches = matchVehicles(prefixes, vehicles);
  const nameOf = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle.name]));

  const teams: TeamPlan[] = prefixes.map((prefix) => {
    const sorted = [...(byTeam.get(prefix) ?? [])].sort((a, b) => {
      if (a.horario !== b.horario) {
        if (a.horario === null) return 1;
        if (b.horario === null) return -1;
        return a.horario.localeCompare(b.horario);
      }
      return a.id - b.id;
    });
    const vehicleId = matches.get(prefix) ?? null;
    return {
      prefix,
      vehicleId,
      vehicleName: vehicleId ? (nameOf.get(vehicleId) ?? null) : null,
      works: sorted.map((item, index) => toWork(item, index + 1, isSuspect(item)))
    };
  });

  return {
    day,
    configured: true,
    updatedAt: meta.updatedAt,
    stale: Boolean(meta.lastError) || !meta.updatedAt || now - meta.updatedAt > STALE_AFTER_MS,
    error: meta.lastError,
    teams,
    unmatched: teams.filter((team) => team.vehicleId === null).map((team) => team.prefix)
  };
}
