import { liveStopAlertable } from "./stop-alerts";
import { routeKm } from "../src/map/travel";
import { MANEUVER_MAX_M, SAME_SPOT_M } from "./split-stops";
import { getJson, onVercel, putJson } from "./storage";
import type { Coordinate, DashboardData, StopPoint, Vehicle } from "../src/types";
import type { GeofenceRecord } from "./geofence";

const API_URL = "https://api.trackceo.com/api";

export interface DeviceConfig {
  imei: string;
  name?: string;
  plate?: string;
  driver?: string;
}

interface TrackRecord {
  imei: string;
  gpstime?: number;
  hearttime?: number;
  longitude: number;
  latitude: number;
  course?: number;
  speed?: number;
  acctime?: number;
  accstatus?: number;
  datastatus?: number;
  todaymileage?: number;
}

let tokenCache: { value: string; expiresAt: number } | null = null;
const TOKEN_KEY = "cache/trackceo-token.json";
/** Token que a API recusou: não reaproveitar do armazenamento. */
let rejectedToken: string | null = null;

/**
 * Quem fala com a Open API. A API sustenta ~1 chamada/s e cada instância do Vercel tem seu próprio
 * ritmo, então no Vercel só a tarefa agendada ("dono") consulta a TrackCEO; as requisições dos
 * usuários só leem o que ela gravou. Fora do Vercel todo processo é dono.
 */
let ownerDepth = onVercel ? 0 : 1;
export function isApiOwner() {
  return ownerDepth > 0;
}
export async function asApiOwner<T>(work: () => Promise<T>): Promise<T> {
  ownerDepth += 1;
  try {
    return await work();
  } finally {
    ownerDepth -= 1;
  }
}

function md5(value: string) {
  return new Bun.CryptoHasher("md5").update(value).digest("hex");
}

function credentials() {
  const account = Bun.env.TRACKCEO_ACCOUNT;
  const password = Bun.env.TRACKCEO_PASSWORD;
  if (!account || !password) return null;
  return { account, password };
}

export function isTrackceoConfigured() {
  return Boolean(credentials());
}

function getConfiguredDevices(): DeviceConfig[] {
  const json = Bun.env.TRACKCEO_VEHICLES_JSON;
  if (json) {
    try {
      const parsed = JSON.parse(json) as DeviceConfig[];
      return parsed.filter((device) => device.imei);
    } catch {
      throw new Error("TRACKCEO_VEHICLES_JSON não contém um JSON válido.");
    }
  }

  return (Bun.env.TRACKCEO_IMEIS ?? "")
    .split(",")
    .map((imei) => imei.trim())
    .filter(Boolean)
    .map((imei, index) => ({
      imei,
      name: `Equipe ${String(index + 1).padStart(2, "0")}`
    }));
}

interface ApiDevice {
  imei: string;
  devicename?: string;
  platenumber?: string;
}

const DEVICE_CACHE_MS = 10 * 60_000;
const MAX_ACCOUNT_DEPTH = 3;
const DEVICE_STALE_MS = 24 * 60 * 60_000;
const DEVICES_KEY = "cache/trackceo-devices.json";
const READER_REFRESH_MS = 60_000;
let deviceCache: { devices: DeviceConfig[]; savedAt: number } | null = null;
let deviceCacheCheckedAt = 0;
let deviceRefresh: Promise<DeviceConfig[]> | null = null;

/** Lê a lista de aparelhos guardada (e relê de tempos em tempos quando só lemos). */
async function loadDeviceCache() {
  const due = Date.now() - deviceCacheCheckedAt >= (isApiOwner() ? Infinity : READER_REFRESH_MS);
  if (deviceCacheCheckedAt && !due) return;
  deviceCacheCheckedAt = Date.now();
  const raw = await getJson<{ devices: DeviceConfig[]; savedAt: number }>(DEVICES_KEY);
  if (raw && Array.isArray(raw.devices) && Date.now() - raw.savedAt < DEVICE_STALE_MS) {
    if (!deviceCache || raw.savedAt >= deviceCache.savedAt) deviceCache = raw;
  }
}

async function saveDeviceCache(cache: { devices: DeviceConfig[]; savedAt: number }) {
  try {
    await putJson(DEVICES_KEY, cache);
  } catch {
    // Cache é só otimização.
  }
}

const RATE_LIMIT_RETRIES = 4;
const MIN_GAP_MS = 800;
const MAX_GAP_MS = 4000;
const INVALID_TOKEN_CODES = new Set([10010, 10011, 10012]);
let lastCallAt = 0;
/**
 * Intervalo entre chamadas. Medido em 15/12/2026: a API sustenta ~1 chamada/s (800 ms de intervalo
 * sem erro; 400 ms bloqueia por alguns minutos). Aumenta se houver limite e volta ao mínimo aos poucos.
 */
let callGapMs = 900;

/** Espera antes de insistir quando a conta está no limite; null = desistir (acabaram as tentativas ou o prazo). */
export function retryWait(attempt: number, now: number, deadlineAt = Number.POSITIVE_INFINITY) {
  const wait = 1000 * (attempt + 1);
  return attempt < RATE_LIMIT_RETRIES && now + wait < deadlineAt ? wait : null;
}

function isRateLimited(payload: { code: number; message?: string }) {
  return payload.code === 10009 || /TPS limit|too frequen/i.test(payload.message ?? "");
}

/**
 * GET na Open API com token. Espaça as chamadas (ritmo adaptativo ao limite de requisições),
 * repete se houver limite de taxa e renova o token se ele foi invalidado (um novo token, pedido
 * por outro processo, invalida o anterior). Com `deadlineAt`, desiste no prazo em vez de insistir:
 * é o caso de quem abriu um veículo e está esperando na tela.
 */
async function apiGet<T extends { code: number; message?: string }>(
  path: string,
  params: Record<string, string>,
  deadlineAt = Number.POSITIVE_INFINITY
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const wait = lastCallAt + callGapMs - Date.now();
    if (Date.now() + Math.max(wait, 0) >= deadlineAt) throw new Error("A TrackCEO não respondeu no prazo.");
    lastCallAt = Date.now() + Math.max(wait, 0);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));

    const token = await getAccessToken();
    const query = new URLSearchParams({ access_token: token, ...params });
    const signal = Number.isFinite(deadlineAt) ? AbortSignal.timeout(Math.max(1, deadlineAt - Date.now())) : undefined;
    const response = await fetch(`${API_URL}${path}?${query}`, { signal });
    if (!response.ok) throw new Error(`Trackceo respondeu HTTP ${response.status}.`);
    const payload = (await response.json()) as T;

    if (isRateLimited(payload)) {
      callGapMs = Math.min(MAX_GAP_MS, Math.round(callGapMs * 1.6));
      const pause = retryWait(attempt, Date.now(), deadlineAt);
      if (pause !== null) {
        await new Promise((resolve) => setTimeout(resolve, pause));
        continue;
      }
      return payload;
    }
    callGapMs = Math.max(MIN_GAP_MS, Math.round(callGapMs * 0.98));

    if (INVALID_TOKEN_CODES.has(payload.code) && attempt < 2) {
      rejectedToken = token;
      tokenCache = null;
      continue;
    }
    return payload;
  }
}

async function listAccountDevices(account: string): Promise<ApiDevice[]> {
  const payload = await apiGet<{ code: number; message?: string; record?: ApiDevice[] }>(
    "/device/list",
    { account }
  );
  if (payload.code !== 0 || !Array.isArray(payload.record)) {
    throw new Error(
      payload.message
        ? `Falha ao consultar dispositivos: ${payload.message}`
        : `Falha ao consultar dispositivos (${payload.code}).`
    );
  }
  return payload.record;
}

/** Subcontas que têm aparelhos próprios (distribuidor e usuário final). */
async function listSubAccounts(account: string): Promise<string[]> {
  const payload = await apiGet<{
    code: number;
    message?: string;
    record?: Array<{ account: string; roletype?: number }>;
  }>("/user/list", { account });
  // Subcontas são complementares: se a consulta falhar, segue só com a conta principal.
  if (payload.code !== 0 || !Array.isArray(payload.record)) return [];
  // Conta virtual (roletype 3) só reagrupa aparelhos e pode trazer os de outros donos,
  // que o token não consegue consultar. Os aparelhos da frota estão nas contas reais.
  return payload.record
    .filter((item) => item.account && item.roletype !== 3)
    .map((item) => item.account);
}

/**
 * Aparelhos da conta e das subcontas reais (a Open API devolve só os da conta consultada;
 * os veículos ficam na subconta distribuidora, e contas virtuais são ignoradas).
 */
export async function getDevices(): Promise<DeviceConfig[]> {
  const configured = getConfiguredDevices();
  if (configured.length) return configured;
  if (!credentials()) return [];
  await loadDeviceCache();

  if (!deviceCache && !isApiOwner()) return []; // quem só lê espera a tarefa agendada descobrir

  if (deviceCache) {
    // Lista recente serve direto; vencida serve do cache e atualiza em segundo plano.
    if (isApiOwner() && Date.now() - deviceCache.savedAt >= DEVICE_CACHE_MS && !deviceRefresh) {
      deviceRefresh = discoverDevices()
        .catch(() => deviceCache?.devices ?? [])
        .finally(() => {
          deviceRefresh = null;
        });
    }
    return deviceCache.devices;
  }
  deviceRefresh ??= discoverDevices().finally(() => {
    deviceRefresh = null;
  });
  return deviceRefresh;
}

async function discoverDevices(): Promise<DeviceConfig[]> {
  const auth = credentials();
  if (!auth) return [];

  const devices = new Map<string, DeviceConfig>();
  const visited = new Set<string>();
  let queue = [auth.account];

  for (let depth = 0; depth <= MAX_ACCOUNT_DEPTH && queue.length; depth += 1) {
    const next: string[] = [];
    for (const account of queue) {
      const key = account.toLowerCase();
      if (visited.has(key)) continue;
      visited.add(key);

      // A conta principal precisa responder; falha em subconta não derruba as demais.
      let records: ApiDevice[] = [];
      try {
        records = await listAccountDevices(account);
      } catch (error) {
        if (depth === 0) throw error;
      }
      for (const device of records) {
        const existing = devices.get(device.imei);
        if (existing?.plate) continue;
        const plateFromName = /^[A-Z]{3}\d[A-Z0-9]\d{2}(?![A-Z0-9])/.exec(
          (device.devicename ?? "").trim().toUpperCase()
        )?.[0];
        devices.set(device.imei, {
          imei: device.imei,
          name: device.devicename || existing?.name,
          plate: device.platenumber || plateFromName || existing?.plate || undefined
        });
      }
      if (depth < MAX_ACCOUNT_DEPTH) next.push(...(await listSubAccounts(account)));
    }
    queue = next;
  }

  const list = [...devices.values()].map((device, index) => ({
    ...device,
    name: device.name || `Equipe ${String(index + 1).padStart(2, "0")}`
  }));
  deviceCache = { devices: list, savedAt: Date.now() };
  await saveDeviceCache(deviceCache);
  return list;
}

async function getAccessToken() {
  if (tokenCache && tokenCache.expiresAt > Date.now() + 5 * 60_000 && tokenCache.value !== rejectedToken) {
    return tokenCache.value;
  }

  // Outro processo/instância pode já ter pedido um token (pedir outro invalida o anterior).
  const shared = await getJson<{ value: string; expiresAt: number }>(TOKEN_KEY);
  if (
    shared &&
    shared.expiresAt > Date.now() + 5 * 60_000 &&
    shared.value !== rejectedToken
  ) {
    tokenCache = shared;
    return shared.value;
  }

  const auth = credentials();
  if (!auth) throw new Error("Credenciais Trackceo não configuradas.");

  const time = Math.floor(Date.now() / 1000);
  const signature = md5(`${md5(auth.password)}${time}`);
  const params = new URLSearchParams({
    time: String(time),
    account: auth.account,
    signature
  });
  const response = await fetch(`${API_URL}/authorization?${params}`);
  if (!response.ok) throw new Error(`Trackceo respondeu HTTP ${response.status}.`);

  const payload = (await response.json()) as {
    code: number;
    message?: string;
    record?: { access_token: string; expires_in: number };
  };
  if (payload.code !== 0 || !payload.record?.access_token) {
    throw new Error(
      payload.message
        ? `Falha de autenticação Trackceo: ${payload.message}`
        : `Falha de autenticação Trackceo (${payload.code}).`
    );
  }

  tokenCache = {
    value: payload.record.access_token,
    expiresAt: Date.now() + payload.record.expires_in * 1000
  };
  try {
    await putJson(TOKEN_KEY, tokenCache);
  } catch {
    // Sem armazenamento, cada processo usa o seu token.
  }
  return tokenCache.value;
}

/** Códigos em que só aquele IMEI é inválido para o token: não impedem os demais. */
const SKIPPABLE_TRACK_CODES = new Set([10013, 20005, 20046, 20089]);

const UNREACHABLE_TTL_MS = 6 * 60 * 60_000;
const UNREACHABLE_KEY = "cache/trackceo-unreachable.json";
const unreachable = new Map<string, number>();
let unreachableLoaded = false;

async function loadUnreachable() {
  if (unreachableLoaded) return;
  unreachableLoaded = true;
  const raw = await getJson<Record<string, number>>(UNREACHABLE_KEY);
  const now = Date.now();
  for (const [imei, until] of Object.entries(raw ?? {})) if (Number(until) > now) unreachable.set(imei, Number(until));
}

async function saveUnreachable() {
  try {
    await putJson(UNREACHABLE_KEY, Object.fromEntries(unreachable));
  } catch {
    // Cache é só otimização.
  }
}

function isUnreachableDevice(payload: { code: number; message?: string }) {
  if (SKIPPABLE_TRACK_CODES.has(payload.code)) return true;
  // Aparelho listado numa subconta, mas fora do alcance deste token.
  return payload.code === 10007 && /can't access to/i.test(payload.message ?? "");
}

/**
 * Consulta posições de um lote. Se a API recusar o lote por causa de um IMEI sem acesso,
 * divide ao meio até isolar o aparelho e segue com os demais.
 */
async function trackBatch(imeis: string[], skipped: string[]): Promise<TrackRecord[]> {
  const payload = await apiGet<{
    code: number;
    message?: string;
    record?: TrackRecord[] | TrackRecord;
  }>("/track", { imeis: imeis.join(",") });

  if (payload.code === 0 && payload.record) {
    return Array.isArray(payload.record) ? payload.record : [payload.record];
  }
  if (isUnreachableDevice(payload)) {
    if (imeis.length === 1) {
      skipped.push(imeis[0]);
      unreachable.set(imeis[0], Date.now() + UNREACHABLE_TTL_MS);
      return [];
    }
    const middle = Math.ceil(imeis.length / 2);
    return [
      ...(await trackBatch(imeis.slice(0, middle), skipped)),
      ...(await trackBatch(imeis.slice(middle), skipped))
    ];
  }
  throw new Error(payload.message || `Falha ao consultar posições (${payload.code}).`);
}

async function getCurrentPositions(devices: DeviceConfig[]) {
  const records: TrackRecord[] = [];
  const skipped: string[] = [];
  await loadUnreachable();
  const now = Date.now();
  for (const [imei, until] of unreachable) if (until <= now) unreachable.delete(imei);
  const queryable = devices.filter((device) => !unreachable.has(device.imei));

  for (let index = 0; index < queryable.length; index += 100) {
    const batch = queryable.slice(index, index + 100).map((device) => device.imei);
    records.push(...(await trackBatch(batch, skipped)));
  }

  if (skipped.length) await saveUnreachable();
  if (skipped.length) {
    console.warn(`Trackceo: ${skipped.length} aparelho(s) sem acesso para consulta de posição (ignorados por 6 h).`);
  }
  return records;
}

export async function getPlayback(
  imei: string,
  beginTime: number,
  endTime: number
): Promise<Coordinate[]> {
  const token = await getAccessToken();
  const params = new URLSearchParams({
    access_token: token,
    imei,
    begintime: String(beginTime),
    endtime: String(endTime)
  });
  const response = await fetch(`${API_URL}/playback?${params}`);
  const payload = (await response.json()) as {
    code: number;
    message?: string;
    record?: string;
  };
  if (payload.code !== 0) {
    throw new Error(payload.message || `Falha ao consultar histórico (${payload.code}).`);
  }

  return (payload.record ?? "")
    .split(";")
    .map((group) => group.trim())
    .filter(Boolean)
    .map((group) => {
      const [longitude, latitude, timestamp, speed] = group.split(",").map(Number);
      return { longitude, latitude, timestamp: timestamp * 1000, speed };
    })
    .filter((point) => Number.isFinite(point.longitude) && Number.isFinite(point.latitude));
}

const BRT_OFFSET_MS = 3 * 60 * 60_000;
const STOP_MIN_MINUTES = 15;
const STOP_RADIUS_M = 80;
const MAX_GAP_MIN = 10;

function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number }
) {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function formatStopLabel(minutes: number) {
  return minutes >= 60 ? `${(minutes / 60).toFixed(1)} h` : `${minutes} min`;
}

/** Pontos de GPS do intervalo, paginando de 1000 em 1000 como pede a Open API. */
export async function fetchPlaybackPoints(imei: string, beginTime: number, endTime: number, deadlineAt?: number) {
  const points: Coordinate[] = [];
  let cursor = beginTime;
  for (let page = 0; page < 20; page += 1) {
    const payload = await apiGet<{ code: number; message?: string; record?: string }>(
      "/playback",
      { imei, begintime: String(cursor), endtime: String(endTime) },
      deadlineAt
    );
    if (payload.code === 20023) break; // sem dados no intervalo
    if (payload.code !== 0) {
      throw new Error(payload.message || `Falha ao consultar histórico (${payload.code}).`);
    }
    const groups = (payload.record ?? "").split(";").map((group) => group.trim()).filter(Boolean);
    let lastTime = cursor;
    for (const group of groups) {
      const [longitude, latitude, time, speed] = group.split(",").map(Number);
      if (![longitude, latitude, time].every(Number.isFinite)) continue;
      lastTime = time;
      const previous = points[points.length - 1];
      if (previous && previous.timestamp === time * 1000) continue;
      points.push({ longitude, latitude, timestamp: time * 1000, speed: speed || 0 });
    }
    if (groups.length < 1000 || lastTime <= cursor) break;
    cursor = lastTime;
  }
  return points.sort((a, b) => a.timestamp - b.timestamp);
}

/** Paradas = permanência de pelo menos 15 min num raio de 80 m, mais início e fim do dia. */
export function detectStops(route: Coordinate[]): StopPoint[] {
  if (route.length < 2) return [];
  const stops: StopPoint[] = [];
  const first = route[0];
  stops.push({
    index: 1,
    kind: "start",
    latitude: first.latitude,
    longitude: first.longitude,
    timestamp: first.timestamp,
    durationMinutes: 0,
    label: "1",
    title: "Início"
  });

  // Primeiro as permanências no raio; depois junta as separadas só por uma manobra no pátio.
  const dwells: Array<{ from: number; to: number }> = [];
  for (let from = 0; from < route.length; ) {
    let to = from;
    while (to + 1 < route.length && distanceMeters(route[from], route[to + 1]) <= STOP_RADIUS_M) {
      to += 1;
    }
    if (route[to].timestamp - route[from].timestamp >= 60_000) {
      const previous = dwells[dwells.length - 1];
      let walked = 0;
      if (previous) for (let i = previous.to + 1; i <= from; i++) walked += distanceMeters(route[i - 1], route[i]);
      if (previous && walked < MANEUVER_MAX_M && distanceMeters(route[previous.from], route[from]) <= SAME_SPOT_M) previous.to = to;
      else dwells.push({ from, to });
    }
    from = to + 1;
  }

  for (const { from, to } of dwells) {
    const minutes = Math.round((route[to].timestamp - route[from].timestamp) / 60_000);
    if (minutes >= STOP_MIN_MINUTES) {
      const anchor = route[from];
      const last = stops[stops.length - 1];
      const nearLast =
        distanceMeters(last, anchor) <= STOP_RADIUS_M * 2;
      if (nearLast && last.kind === "start") {
        stops[0] = {
          ...last,
          kind: "stop",
          durationMinutes: minutes,
          stayMinutes: minutes,
          title: `Parada · ${formatStopLabel(minutes)}`
        };
      } else if (!nearLast) {
        const index = stops.length + 1;
        stops.push({
          index,
          kind: "stop",
          latitude: anchor.latitude,
          longitude: anchor.longitude,
          timestamp: anchor.timestamp,
          durationMinutes: minutes,
          stayMinutes: minutes,
          label: String(index),
          title: `Parada · ${formatStopLabel(minutes)}`
        });
      }
    }
  }

  const end = route[route.length - 1];
  const lastStop = stops[stops.length - 1];
  if (distanceMeters(lastStop, end) > STOP_RADIUS_M * 2) {
    const index = stops.length + 1;
    stops.push({
      index,
      kind: "end",
      latitude: end.latitude,
      longitude: end.longitude,
      timestamp: end.timestamp,
      durationMinutes: 0,
      label: String(index),
      title: "Fim"
    });
  }
  return stops;
}

/** Percurso de hoje (fuso -03:00) de um veículo, direto da Open API. */
export async function getLiveVehicleDay(imei: string, deadlineAt?: number) {
  const now = Date.now();
  const day = new Date(now - BRT_OFFSET_MS).toISOString().slice(0, 10);
  const startOfDay = Date.parse(`${day}T00:00:00-03:00`);
  const route = await fetchPlaybackPoints(
    imei,
    Math.floor(startOfDay / 1000),
    Math.floor(now / 1000),
    deadlineAt
  );
  return describeDay(day, route);
}

/** Paradas, tempo rodando e km de um percurso do dia. */
export function describeDay(day: string, route: Coordinate[]) {
  let movingMs = 0;
  for (let index = 1; index < route.length; index += 1) {
    const gapMs = route[index].timestamp - route[index - 1].timestamp;
    if (route[index].speed > 0 && gapMs <= MAX_GAP_MIN * 60_000) movingMs += gapMs;
  }

  return {
    day,
    route,
    stops: detectStops(route),
    movingMinutes: Math.round(movingMs / 60_000),
    distanceKm: Number(routeKm(route).toFixed(1))
  };
}

// ---- Quilometragem diária (/api/device/mileage) ----
// A API só aceita dias já fechados (até 00:00 de hoje, fuso -03:00); dias fechados não mudam,
// então ficam em disco e cada dia é consultado uma única vez.
const MILEAGE_KEY = "cache/trackceo-mileage.json";
const MILEAGE_KEEP_DAYS = 45;
type MileageByDay = Record<string, Record<string, number>>;
let mileageCache: MileageByDay = {};
let mileageCheckedAt = 0;
let mileageQueue: Promise<void> = Promise.resolve();

/** Lê a quilometragem guardada; quem só lê relê de tempos em tempos para ver dias novos. */
async function loadMileageCache() {
  if (mileageCheckedAt && (isApiOwner() || Date.now() - mileageCheckedAt < READER_REFRESH_MS)) return;
  mileageCheckedAt = Date.now();
  const stored = await getJson<MileageByDay>(MILEAGE_KEY);
  if (stored) mileageCache = { ...stored, ...mileageCache };
}

function brtDayKey(offsetDays: number) {
  const base = Date.now() - BRT_OFFSET_MS - offsetDays * 86_400_000;
  return new Date(base).toISOString().slice(0, 10);
}

async function fetchMileageDay(day: string, imeis: string[]) {
  const begin = Math.floor(Date.parse(`${day}T00:00:00-03:00`) / 1000);
  const end = begin + 86_400;
  const result: Record<string, number> = {};
  for (let index = 0; index < imeis.length; index += 100) {
    const payload = await apiGet<{
      code: number;
      message?: string;
      record?: Array<{ imei: string; mileage: number }>;
    }>("/device/mileage", {
      imeis: imeis.slice(index, index + 100).join(","),
      begintime: String(begin),
      endtime: String(end)
    });
    if (payload.code !== 0 || !Array.isArray(payload.record)) {
      throw new Error(payload.message || `Falha ao consultar quilometragem (${payload.code}).`);
    }
    for (const row of payload.record) result[row.imei] = Number(row.mileage) || 0;
  }
  return result;
}

async function fillMileage(days: string[]) {
  const missing = days.filter((day) => !mileageCache[day]);
  if (!missing.length) return;
  const imeis = (await getDevices()).map((device) => device.imei);
  for (const day of missing) {
    try {
      mileageCache[day] = await fetchMileageDay(day, imeis);
    } catch {
      // Dia sem resposta agora: tenta de novo na próxima chamada.
    }
  }
  const keep = Object.keys(mileageCache).sort().slice(-MILEAGE_KEEP_DAYS);
  mileageCache = Object.fromEntries(keep.map((day) => [day, mileageCache[day]]));
  try {
    await putJson(MILEAGE_KEY, mileageCache);
  } catch {
    // Cache é só otimização.
  }
}

/** Dias fechados (anteriores a hoje, -03:00) entre os pedidos: só eles existem na API. */
function closedDays(days: string[]) {
  const today = brtDayKey(0);
  return days.filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && day < today);
}

/**
 * Garante a quilometragem dos dias pedidos no cache (consultas em fila, uma vez por dia).
 * Devolve `false` só se algum dia fechado ficou sem dado; nunca lança.
 */
export async function ensureMileageDays(days: string[]): Promise<boolean> {
  if (!credentials()) return true;
  const wanted = closedDays(days);
  if (!wanted.length) return true;
  await loadMileageCache();
  await loadDeviceCache(); // a consulta por placa precisa da lista de aparelhos
  if (!isApiOwner()) return wanted.every((day) => Boolean(mileageCache[day])); // só a tarefa agendada consulta a API
  mileageQueue = mileageQueue.then(() => fillMileage(wanted)).catch(() => undefined);
  await mileageQueue;
  return wanted.every((day) => Boolean(mileageCache[day]));
}

export function plateKey(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Consulta síncrona da quilometragem (km) de uma placa num dia fechado; `undefined` se a API
 * não tem o dado. Use depois de `ensureMileageDays`.
 */
export function makeMileageLookup(day: string) {
  const byDay = mileageCache[day];
  if (!byDay || !deviceCache) return (_plate: string) => undefined as number | undefined;
  const imeiByPlate = new Map<string, string>();
  for (const device of deviceCache.devices) {
    if (device.plate) imeiByPlate.set(plateKey(device.plate), device.imei);
  }
  return (plate: string) => {
    const imei = imeiByPlate.get(plateKey(plate));
    const value = imei ? byDay[imei] : undefined;
    return typeof value === "number" ? value : undefined;
  };
}

/** Quilometragem por dia (km) dos últimos `days` dias fechados, do mais antigo ao mais recente. */
export async function getDailyMileage(days = 7) {
  await loadMileageCache();
  const count = Math.min(Math.max(Math.floor(days) || 7, 1), MILEAGE_KEEP_DAYS);
  const keys = Array.from({ length: count }, (_, index) => brtDayKey(count - index));
  await ensureMileageDays(keys);

  const devices = await getDevices();
  const vehicles = devices
    .map((device) => ({
      imei: device.imei,
      plate: device.plate ?? "",
      km: keys.map((day) => {
        const value = mileageCache[day]?.[device.imei];
        return typeof value === "number" ? Number(value.toFixed(1)) : null;
      })
    }))
    .filter((vehicle) => vehicle.km.some((value) => value !== null));
  return { days: keys, vehicles };
}

/** Último instante de GPS (segundos) de cada aparelho, para pular quem não transmitiu num dia. */
export async function getDeviceLastSeen() {
  const devices = await getDevices();
  const records = await getCurrentPositions(devices);
  return new Map(records.map((record) => [record.imei, record.gpstime ?? 0]));
}

/** Aquece a lista de aparelhos para a primeira carga do painel não esperar a descoberta. */
export async function warmTrackceo() {
  if (!credentials()) return;
  await getDevices();
}

export async function getTrackceoDashboard(): Promise<DashboardData> {
  const devices = await getDevices();
  const records = await getCurrentPositions(devices);
  const byImei = new Map(devices.map((device) => [device.imei, device]));

  // Aparelho que nunca transmitiu vem com coordenadas 0,0: sem posição para mostrar no mapa.
  const positioned = records.filter(
    (record) => Number.isFinite(record.latitude) && (record.latitude !== 0 || record.longitude !== 0)
  );

  const vehicles: Vehicle[] = positioned.map((record, index) => {
    const device = byImei.get(record.imei) ?? { imei: record.imei };
    const offline = record.datastatus === 4 || record.datastatus === 1;
    const stopped = !offline && (record.speed ?? 0) === 0;
    const stoppedMinutes = stopped ? Math.floor((record.acctime ?? 0) / 60) : 0;

    return {
      id: record.imei,
      imei: record.imei,
      name: device.name || `Equipe ${String(index + 1).padStart(2, "0")}`,
      plate: device.plate || "Não informado",
      driver: device.driver || "Não informado",
      status: offline ? "offline" : stopped ? "stopped" : "moving",
      speed: record.speed ?? 0,
      latitude: record.latitude,
      longitude: record.longitude,
      heading: record.course ?? 0,
      lastUpdate: (record.gpstime ?? record.hearttime ?? 0) * 1000,
      stoppedMinutes,
      distanceTodayKm: Math.max(0, (record.todaymileage ?? 0) / 1000),
      stops: [],
      route: [],
      repeatedSegments: 0
    };
  });

  // Em movimento primeiro, depois parados, depois offline; dentro de cada grupo, o mais recente.
  const statusRank = { moving: 0, stopped: 1, service: 2, offline: 3 } as const;
  vehicles.sort(
    (a, b) => statusRank[a.status] - statusRank[b.status] || b.lastUpdate - a.lastUpdate
  );

  const alerts = vehicles
    .filter((vehicle) => vehicle.status === "offline" || liveStopAlertable(Date.now(), vehicle.stoppedMinutes))
    .map((vehicle) => ({
      id: `${vehicle.id}-${vehicle.status}`,
      vehicleId: vehicle.id,
      severity: vehicle.status === "offline" ? ("critical" as const) : ("warning" as const),
      title: vehicle.status === "offline" ? "Veículo sem comunicação" : "Parada acima do limite",
      detail:
        vehicle.status === "offline"
          ? `Último sinal às ${new Date(vehicle.lastUpdate).toLocaleTimeString("pt-BR")}`
          : `Imóvel há ${vehicle.stoppedMinutes} min`,
      occurredAt: vehicle.lastUpdate,
      action: "Ver no mapa"
    }));

  return {
    source: "trackceo",
    generatedAt: Date.now(),
    vehicles,
    alerts
  };
}

/**
 * Lista todas as cercas virtuais da conta (leitura). Devolve null se a conta não estiver configurada.
 * Pagina de 100 em 100; para em 20 páginas por segurança.
 */
export async function fetchGeofenceRecords(): Promise<GeofenceRecord[] | null> {
  const auth = credentials();
  if (!auth) return null;
  const records: GeofenceRecord[] = [];
  for (let page = 1; page <= 20; page += 1) {
    const payload = await apiGet<{ code: number; message?: string; record?: GeofenceRecord[] }>("/geofence/list", {
      account: auth.account,
      pagenumber: String(page),
      pagesize: "100"
    });
    if (payload.code !== 0) throw new Error(payload.message ? `Falha ao listar cercas: ${payload.message}` : `Falha ao listar cercas (${payload.code}).`);
    const batch = Array.isArray(payload.record) ? payload.record : [];
    records.push(...batch);
    if (batch.length < 100) break;
  }
  return records;
}
