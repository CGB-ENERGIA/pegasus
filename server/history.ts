import { isPlate } from "../src/map/checklist";
import type { OperationAlert } from "../src/types";
import { createDayFiles } from "./day-files";
import { parseVehicleLabel } from "./import-shared";
import { getJson, onVercel, putJson, store } from "./storage";
import {
  fetchPlaybackPoints,
  getDeviceLastSeen,
  getDevices,
  type DeviceConfig
} from "./trackceo";

/**
 * Histórico de percursos montado a partir do /api/playback da Open API TrackCEO.
 * Cada dia fechado vira um arquivo em data/history com os segmentos (dirigindo/parado) de cada
 * veículo, no mesmo formato que o relatório de percurso importado tinha, e os trechos de
 * excesso de velocidade calculados dos pontos de GPS.
 */

export interface HistorySegment {
  state: "drive" | "park";
  startTime: string;
  endTime: string;
  distanceKm: number;
  durationMinutes: number;
  start: { latitude: number; longitude: number } | null;
  end: { latitude: number; longitude: number } | null;
  /** Caminho simplificado do trecho: [latitude, longitude, segundos, km/h]. */
  path?: number[][];
}

export interface SpeedingSegment {
  startTime: string;
  endTime: string;
  distanceKm: number;
  maxSpeed: number;
  minSpeed: number;
  durationLabel: string;
  start: { latitude: number; longitude: number };
  end: { latitude: number; longitude: number };
}

export interface HistoryVehicle {
  imei: string;
  id: string;
  code: string;
  plate: string;
  name: string;
  segments: HistorySegment[];
  speeding: SpeedingSegment[];
}

interface HistoryDayFile {
  version: number;
  day: string;
  builtAt: number;
  complete: boolean;
  done: string[];
  vehicles: HistoryVehicle[];
}

const FILE_VERSION = 1;
const STATUS_KEY = "sync/trackceo-status.json";
const MANIFEST_KEY = "history-meta/manifest.json";

/** Dias fechados que o histórico mantém atualizados. */
export const HISTORY_DAYS = Math.max(1, Number(Bun.env.TRACKCEO_HISTORY_DAYS) || 14);
const KEEP_DAYS = 60;
/** Limite de velocidade para marcar excesso (km/h). */
export const SPEED_LIMIT_KMH = Number(Bun.env.TRACKCEO_SPEED_LIMIT_KMH) || 80;

const BRT_OFFSET_MS = 3 * 60 * 60_000;
const PARK_RADIUS_M = 80;
const PARK_MIN_MS = 5 * 60_000;
const MOVE_MIN_KMH = 5;
const MOVE_MIN_METERS = 10;
const MOVE_MAX_GAP_MS = 10 * 60_000;
const SIMPLIFY_TOLERANCE_M = 12;
const MAX_PATH_POINTS = 300;
const MAX_SANE_SPEED = 250;
const SPEED_BREAK_MS = 3 * 60_000;
const DEVICE_GAP_MS = 0;
const DEVICE_RETRIES = 4;
const DEVICE_CONCURRENCY = 1;

interface Pt {
  lat: number;
  lon: number;
  t: number;
  v: number;
}

function haversine(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function stamp(ms: number) {
  return new Date(ms - BRT_OFFSET_MS).toISOString().slice(0, 19).replace("T", " ");
}

function round5(value: number) {
  return Math.round(value * 1e5) / 1e5;
}

export function brtDay(offsetDays: number) {
  return new Date(Date.now() - BRT_OFFSET_MS - offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/** Dias fechados da janela, do mais recente ao mais antigo. */
export function historyTargetDays() {
  return Array.from({ length: HISTORY_DAYS }, (_, index) => brtDay(index + 1));
}

// ---------------------------------------------------------------------------
// Construção dos segmentos a partir dos pontos de GPS
// ---------------------------------------------------------------------------

/** Douglas-Peucker em metros (aproximação plana, suficiente para trajetos urbanos). */
function simplify(points: Pt[], tolerance: number) {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  const cosLat = Math.cos((points[0].lat * Math.PI) / 180);
  const toXY = (p: Pt) => [p.lon * 111_320 * cosLat, p.lat * 110_540];

  while (stack.length) {
    const [from, to] = stack.pop()!;
    const [ax, ay] = toXY(points[from]);
    const [bx, by] = toXY(points[to]);
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    let maxDist = 0;
    let index = -1;
    for (let i = from + 1; i < to; i += 1) {
      const [px, py] = toXY(points[i]);
      const dist =
        len === 0 ? Math.hypot(px - ax, py - ay) : Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
      if (dist > maxDist) {
        maxDist = dist;
        index = i;
      }
    }
    if (index !== -1 && maxDist > tolerance) {
      keep[index] = 1;
      stack.push([from, index], [index, to]);
    }
  }
  return points.filter((_, index) => keep[index] === 1);
}

function driveSegment(points: Pt[]): HistorySegment | null {
  if (points.length < 2) return null;
  let meters = 0;
  for (let i = 1; i < points.length; i += 1) meters += haversine(points[i - 1], points[i]);
  const first = points[0];
  const last = points[points.length - 1];
  const minutes = (last.t - first.t) / 60_000;
  if (meters < 20) return null;

  let path = simplify(points, SIMPLIFY_TOLERANCE_M);
  if (path.length > MAX_PATH_POINTS) {
    const step = path.length / MAX_PATH_POINTS;
    path = path.filter((_, index) => index === 0 || index === path.length - 1 || index % Math.ceil(step) === 0);
  }
  return {
    state: "drive",
    startTime: stamp(first.t),
    endTime: stamp(last.t),
    distanceKm: Number((meters / 1000).toFixed(2)),
    durationMinutes: Number(minutes.toFixed(2)),
    start: { latitude: round5(first.lat), longitude: round5(first.lon) },
    end: { latitude: round5(last.lat), longitude: round5(last.lon) },
    path: path.map((p) => [round5(p.lat), round5(p.lon), Math.round(p.t / 1000), Math.round(p.v)])
  };
}

function parkSegment(from: Pt, to: Pt): HistorySegment {
  const place = { latitude: round5(from.lat), longitude: round5(from.lon) };
  return {
    state: "park",
    startTime: stamp(from.t),
    endTime: stamp(to.t),
    distanceKm: 0,
    durationMinutes: Number(((to.t - from.t) / 60_000).toFixed(2)),
    start: place,
    end: place
  };
}

/**
 * Divide o dia em deslocamentos e estacionamentos pelos intervalos entre pontos.
 * O aparelho só transmite com frequência em movimento: um intervalo conta como "dirigindo" se há
 * velocidade (≥ 5 km/h) e deslocamento real (≥ 10 m) e o intervalo é curto (≤ 10 min). Todo o
 * resto (sem sinal, parado, oscilação do GPS) é estacionamento no último ponto conhecido.
 */
export function buildSegments(points: Pt[]): HistorySegment[] {
  if (points.length < 2) return [];

  const moving: boolean[] = [];
  for (let k = 1; k < points.length; k += 1) {
    const dt = points[k].t - points[k - 1].t;
    const fast = Math.max(points[k].v, points[k - 1].v) >= MOVE_MIN_KMH;
    moving.push(dt > 0 && dt <= MOVE_MAX_GAP_MS && fast && haversine(points[k - 1], points[k]) >= MOVE_MIN_METERS);
  }

  // Trechos contínuos em movimento: [índice do primeiro ponto, índice do último ponto].
  let runs: Array<[number, number]> = [];
  for (let k = 0; k < moving.length; k += 1) {
    if (!moving[k]) continue;
    const last = runs[runs.length - 1];
    if (last && last[1] === k) last[1] = k + 1;
    else runs.push([k, k + 1]);
  }

  // Paradas curtas (< 5 min) entre dois trechos fazem parte do mesmo deslocamento.
  const joined: Array<[number, number]> = [];
  for (const run of runs) {
    const last = joined[joined.length - 1];
    if (last && points[run[0]].t - points[last[1]].t < PARK_MIN_MS) last[1] = run[1];
    else joined.push([run[0], run[1]]);
  }
  runs = joined;

  const segments: HistorySegment[] = [];
  const push = (segment: HistorySegment | null) => {
    if (segment) segments.push(segment);
  };

  if (!runs.length) {
    // Só pontos parados no dia.
    const first = points[0];
    const last = points[points.length - 1];
    if (last.t - first.t >= 60_000) push(parkSegment(first, last));
    return segments;
  }

  let cursor = points[0];
  for (const [from, to] of runs) {
    const start = points[from];
    // Estacionamento entre o fim do trecho anterior (ou o 1º ponto) e o início deste.
    if (start.t - cursor.t >= 60_000) push(parkSegment(cursor, start));
    push(driveSegment(points.slice(from, to + 1)));
    cursor = points[to];
  }
  const lastPoint = points[points.length - 1];
  if (lastPoint.t - cursor.t >= 60_000) push(parkSegment(cursor, lastPoint));
  return segments;
}

function durationLabel(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [hours ? `${hours}h` : "", minutes ? `${minutes}m` : "", `${seconds}s`].filter(Boolean).join(" ");
}

/** Trechos contínuos acima do limite de velocidade (mínimo de 2 pontos, ignora ruído de GPS). */
export function buildSpeeding(points: Pt[], limit = SPEED_LIMIT_KMH): SpeedingSegment[] {
  const runs: Pt[][] = [];
  let current: Pt[] = [];
  for (const point of points) {
    const over = point.v > limit && point.v <= MAX_SANE_SPEED;
    const previous = current[current.length - 1];
    if (over && (!previous || point.t - previous.t <= SPEED_BREAK_MS)) {
      current.push(point);
      continue;
    }
    if (current.length) runs.push(current);
    current = over ? [point] : [];
  }
  if (current.length) runs.push(current);

  return runs
    .filter((run) => run.length >= 2)
    .map((run) => {
      let meters = 0;
      for (let i = 1; i < run.length; i += 1) meters += haversine(run[i - 1], run[i]);
      const first = run[0];
      const last = run[run.length - 1];
      return {
        startTime: stamp(first.t),
        endTime: stamp(last.t),
        distanceKm: Number((meters / 1000).toFixed(2)),
        maxSpeed: Math.round(Math.max(...run.map((p) => p.v))),
        minSpeed: Math.round(Math.min(...run.map((p) => p.v))),
        durationLabel: durationLabel(last.t - first.t),
        start: { latitude: round5(first.lat), longitude: round5(first.lon) },
        end: { latitude: round5(last.lat), longitude: round5(last.lon) }
      };
    });
}

function cleanPoints(raw: Array<{ latitude: number; longitude: number; timestamp: number; speed: number }>) {
  return raw
    .filter(
      (p) =>
        Number.isFinite(p.latitude) &&
        Number.isFinite(p.longitude) &&
        (Math.abs(p.latitude) > 0.0001 || Math.abs(p.longitude) > 0.0001)
    )
    .map((p) => ({ lat: p.latitude, lon: p.longitude, t: p.timestamp, v: p.speed || 0 }))
    .sort((a, b) => a.t - b.t);
}

function vehicleMeta(device: DeviceConfig) {
  const label = parseVehicleLabel(device.name || device.plate || device.imei);
  const plate = (device.plate || label.plate || device.imei).toUpperCase();
  const code = device.imei.slice(-5);
  return { imei: device.imei, id: code, code, plate, name: label.name || plate };
}

export function buildHistoryVehicle(device: DeviceConfig, raw: Parameters<typeof cleanPoints>[0]) {
  const points = cleanPoints(raw);
  const segments = buildSegments(points);
  if (!segments.length) return null;
  return { ...vehicleMeta(device), segments, speeding: buildSpeeding(points) } satisfies HistoryVehicle;
}

// ---------------------------------------------------------------------------
// Arquivos por dia
// ---------------------------------------------------------------------------

const dayKey = (day: string) => `history/${day}.json`;
const DAY_KEY_PATTERN = /^history\/(\d{4}-\d{2}-\d{2})\.json$/;

async function readDay(day: string): Promise<HistoryDayFile | null> {
  const parsed = await getJson<HistoryDayFile>(dayKey(day));
  return parsed && parsed.version === FILE_VERSION ? parsed : null;
}

type Manifest = Record<string, { complete: boolean; builtAt: number }>;

/** Quais dias estão completos, sem baixar os arquivos grandes de cada dia. */
async function readManifest(): Promise<Manifest> {
  const stored = await getJson<Manifest>(MANIFEST_KEY);
  if (stored) return stored;
  // Primeira vez (ou arquivo antigo): reconstrói a partir dos próprios dias.
  const rebuilt: Manifest = {};
  for (const day of await listDayFiles()) {
    const file = await readDay(day);
    if (file) rebuilt[day] = { complete: file.complete, builtAt: file.builtAt };
  }
  if (Object.keys(rebuilt).length) await putJson(MANIFEST_KEY, rebuilt);
  return rebuilt;
}

async function writeDay(file: HistoryDayFile) {
  await putJson(dayKey(file.day), file);
  const manifest = await readManifest();
  manifest[file.day] = { complete: file.complete, builtAt: file.builtAt };
  await putJson(MANIFEST_KEY, manifest);
}

async function listDayInfos() {
  return (await store.list("history/")).filter((info) => DAY_KEY_PATTERN.test(info.key));
}

async function listDayFiles() {
  return (await listDayInfos()).map((info) => info.key.replace(DAY_KEY_PATTERN, "$1")).sort();
}

async function pruneOldDays() {
  const limit = brtDay(KEEP_DAYS);
  const manifest = await readManifest();
  let changed = false;
  for (const day of await listDayFiles()) {
    if (day >= limit) continue;
    await store.del(dayKey(day));
    delete manifest[day];
    changed = true;
  }
  if (changed) await putJson(MANIFEST_KEY, manifest);
}

// ---------------------------------------------------------------------------
// Leitura para o restante do sistema
// ---------------------------------------------------------------------------

export interface HistoryReport {
  signature: string;
  availableDays: string[];
  vehicles: Array<{
    id: string;
    code: string;
    plate: string;
    name: string;
    segments: HistorySegment[];
  }>;
  speedingByDay: Map<string, Array<Pick<HistoryVehicle, "id" | "code" | "plate" | "name" | "speeding">>>;
}

let reportCache: { checkedAt: number; report: HistoryReport | null } | null = null;
let reportLoading: Promise<HistoryReport | null> | null = null;
/** No Vercel cada conferência é uma chamada ao armazenamento: confere com menos frequência. */
const SIGNATURE_TTL_MS = onVercel ? 30_000 : 3_000;

function toMs(value: string) {
  return Date.parse(`${value.replace(" ", "T")}-03:00`);
}

function mergeAcrossDays(segments: HistorySegment[]) {
  // Entre dois dias (ou após um silêncio do aparelho) o veículo ficou parado onde parou:
  // preenche a lacuna com estacionamento e junta estacionamentos vizinhos no mesmo lugar.
  const merged: HistorySegment[] = [];
  for (const raw of segments) {
    const segment = { ...raw };
    const last = merged[merged.length - 1];
    if (!last) {
      merged.push(segment);
      continue;
    }

    const gapMs = toMs(segment.startTime) - toMs(last.endTime);
    if (gapMs >= 60_000 && last.state === "drive" && segment.state === "drive" && last.end) {
      merged.push({
        state: "park",
        startTime: last.endTime,
        endTime: segment.startTime,
        distanceKm: 0,
        durationMinutes: Number((gapMs / 60_000).toFixed(2)),
        start: last.end,
        end: last.end
      });
    } else if (gapMs >= 60_000 && last.state === "park" && segment.state === "drive") {
      last.endTime = segment.startTime;
      last.durationMinutes = Number(((toMs(last.endTime) - toMs(last.startTime)) / 60_000).toFixed(2));
    }

    const tail = merged[merged.length - 1];
    if (
      tail.state === "park" &&
      segment.state === "park" &&
      tail.end &&
      segment.start &&
      haversine(
        { lat: tail.end.latitude, lon: tail.end.longitude },
        { lat: segment.start.latitude, lon: segment.start.longitude }
      ) <= PARK_RADIUS_M * 2
    ) {
      tail.endTime = segment.endTime;
      tail.durationMinutes = Number(((toMs(tail.endTime) - toMs(tail.startTime)) / 60_000).toFixed(2));
      continue;
    }
    merged.push(segment);
  }
  return merged;
}

const loadDayFiles = createDayFiles<HistoryDayFile>(async (key) => {
  const bytes = await store.getBytes(key);
  if (!bytes) throw new Error(`Não foi possível ler ${key}.`);
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as HistoryDayFile;
  return parsed.version === FILE_VERSION ? parsed : null;
});

export const closedDays = (manifest: Manifest | null) =>
  Object.keys(manifest ?? {}).filter((day) => manifest![day].complete).sort();

let daysCache: { checkedAt: number; days: Promise<string[]> } | null = null;

/** Só a lista dos dias completos, de um arquivo pequeno: quem não precisa dos percursos não espera por eles. */
export async function loadAvailableDays(): Promise<string[]> {
  const now = Date.now();
  if (reportCache?.report && now - reportCache.checkedAt < SIGNATURE_TTL_MS) return reportCache.report.availableDays;
  if (!daysCache || now - daysCache.checkedAt >= SIGNATURE_TTL_MS) {
    const days = getJson<Manifest>(MANIFEST_KEY).then(async (manifest) => {
      const listed = closedDays(manifest);
      return listed.length ? listed : ((await loadHistoryReport())?.availableDays ?? []);
    });
    daysCache = { checkedAt: now, days };
    days.catch(() => (daysCache = null));
  }
  return daysCache.days;
}

/** Relatório consolidado dos dias completos (com cache por assinatura dos arquivos). */
export async function loadHistoryReport(): Promise<HistoryReport | null> {
  if (reportCache && Date.now() - reportCache.checkedAt < SIGNATURE_TTL_MS) return reportCache.report;
  reportLoading ??= buildHistoryReport().finally(() => {
    reportLoading = null;
  });
  return reportLoading;
}

async function buildHistoryReport(): Promise<HistoryReport | null> {
  const now = Date.now();
  const infos = await listDayInfos();
  const signature = infos.map((info) => `${info.key}:${info.etag}`).join("|");
  if (reportCache?.report && reportCache.report.signature === signature) {
    reportCache.checkedAt = now;
    return reportCache.report;
  }

  const days: string[] = [];
  const byVehicle = new Map<string, HistoryReport["vehicles"][number]>();
  const speedingByDay = new Map<string, HistoryReport["speedingByDay"] extends Map<string, infer V> ? V : never>();

  const { files, missing } = await loadDayFiles(infos);
  for (const [index, file] of files.entries()) {
    const day = infos[index].key.replace(DAY_KEY_PATTERN, "$1");
    if (!file?.complete || !file.vehicles.length) continue;
    days.push(day);
    const speedingRows: Array<Pick<HistoryVehicle, "id" | "code" | "plate" | "name" | "speeding">> = [];
    for (const vehicle of file.vehicles) {
      const entry =
        byVehicle.get(vehicle.imei) ??
        { id: vehicle.id, code: vehicle.code, plate: vehicle.plate, name: vehicle.name, segments: [] };
      // Dias guardados antes de a placa ser corrigida no rastreador seguem a placa certa dos dias novos.
      if (!isPlate(entry.plate) && isPlate(vehicle.plate)) Object.assign(entry, { plate: vehicle.plate, name: vehicle.name });
      entry.segments.push(...vehicle.segments);
      byVehicle.set(vehicle.imei, entry);
      if (vehicle.speeding.length) {
        speedingRows.push({
          id: vehicle.id,
          code: vehicle.code,
          plate: vehicle.plate,
          name: vehicle.name,
          speeding: vehicle.speeding
        });
      }
    }
    speedingByDay.set(day, speedingRows);
  }

  // Ids iguais (últimos 5 dígitos do IMEI) em aparelhos diferentes: usa o IMEI completo.
  const seen = new Map<string, number>();
  for (const [, entry] of byVehicle) seen.set(entry.id, (seen.get(entry.id) ?? 0) + 1);
  for (const [imei, entry] of byVehicle) {
    if ((seen.get(entry.id) ?? 0) > 1) {
      entry.id = imei;
      entry.code = imei;
    }
  }

  const report: HistoryReport | null = days.length
    ? {
        // Faltou baixar algum dia: a assinatura não bate, e a próxima conferência tenta só ele de novo.
        signature: missing.length ? `${signature}|falta:${missing.join(",")}` : signature,
        availableDays: days,
        vehicles: [...byVehicle.values()].map((entry) => ({
          ...entry,
          segments: mergeAcrossDays(entry.segments)
        })),
        speedingByDay
      }
    : null;
  reportCache = { checkedAt: now, report };
  return report;
}

/** Alertas de excesso de velocidade do dia (substitui o relatório de excesso do portal). */
export async function speedingAlertsForDay(day: string): Promise<OperationAlert[]> {
  const report = await loadHistoryReport();
  const rows = report?.speedingByDay.get(day) ?? [];
  const idOverride = new Map(report?.vehicles.map((v) => [v.plate, v.id]) ?? []);
  return rows
    .map((row) => {
      const peak = Math.max(...row.speeding.map((segment) => segment.maxSpeed));
      const last = row.speeding[row.speeding.length - 1];
      const totalSeconds = row.speeding.reduce((sum, segment) => {
        const start = Date.parse(`${segment.startTime.replace(" ", "T")}-03:00`);
        const end = Date.parse(`${segment.endTime.replace(" ", "T")}-03:00`);
        return sum + Math.max(0, end - start) / 1000;
      }, 0);
      return {
        id: `excess-${row.id}-${day}`,
        vehicleId: idOverride.get(row.plate) ?? row.id,
        severity: peak >= 100 ? ("critical" as const) : ("warning" as const),
        title: "Excesso de velocidade",
        detail: `${row.speeding.length} trecho(s) · pico ${peak} km/h · ${Math.max(1, Math.round(totalSeconds / 60))} min`,
        occurredAt: Date.parse(`${last.endTime.replace(" ", "T")}-03:00`),
        action: "Ver trechos"
      };
    })
    .sort((a, b) => b.occurredAt - a.occurredAt);
}

// ---------------------------------------------------------------------------
// Sincronização com a API
// ---------------------------------------------------------------------------

export interface HistorySyncProgress {
  day: string | null;
  daysDone: number;
  daysTotal: number;
  vehiclesDone: number;
  vehiclesTotal: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function dayRange(day: string) {
  const begin = Math.floor(Date.parse(`${day}T00:00:00-03:00`) / 1000);
  return { begin, end: begin + 86_400 - 1 };
}

/** Dias da janela que ainda não estão completos. */
export async function pendingHistoryDays() {
  const manifest = await readManifest();
  return historyTargetDays().filter((day) => !manifest[day]?.complete);
}

/**
 * Baixa do /api/playback os dias pendentes (do mais recente ao mais antigo), um veículo por vez,
 * gravando o progresso para retomar depois de um reinício.
 */
export interface HistorySyncOptions {
  onProgress?: (progress: HistorySyncProgress) => void;
  /** Instante (ms) em que a rodada deve parar; o que faltar continua na próxima. */
  deadlineAt?: number;
  /** Chamado entre aparelhos (ex.: para atualizar a posição ao vivo no meio da rodada). */
  onTick?: () => Promise<void> | void;
}

export async function syncHistory(options: HistorySyncOptions = {}) {
  const { onProgress, deadlineAt, onTick } = options;
  const timeUp = () => Boolean(deadlineAt && Date.now() >= deadlineAt);
  const pending = await pendingHistoryDays();
  if (!pending.length) return { days: 0, vehicles: 0, interrupted: false };

  const [devices, lastSeen] = await Promise.all([getDevices(), getDeviceLastSeen()]);
  let totalVehicles = 0;

  for (const [dayIndex, day] of pending.entries()) {
    const { begin, end } = dayRange(day);
    const existing = await readDay(day);
    const file: HistoryDayFile = existing ?? {
      version: FILE_VERSION,
      day,
      builtAt: Date.now(),
      complete: false,
      done: [],
      vehicles: []
    };
    const doneSet = new Set(file.done);
    // Só quem transmitiu no dia ou depois pode ter pontos nele.
    const eligible = devices.filter((device) => (lastSeen.get(device.imei) ?? 0) >= begin);
    const todo = eligible.filter((device) => !doneSet.has(device.imei));
    let failed = 0;

    let completed = 0;
    let nextIndex = 0;

    const processDevice = async (device: DeviceConfig) => {
      let raw: Awaited<ReturnType<typeof fetchPlaybackPoints>> | null = null;
      let skip = false;
      for (let attempt = 0; attempt < DEVICE_RETRIES; attempt += 1) {
        try {
          raw = await fetchPlaybackPoints(device.imei, begin, end);
          break;
        } catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (/can't access|not exist|doesn't exist|expired/i.test(message)) {
            skip = true; // aparelho fora do alcance deste token: não adianta tentar de novo
            break;
          }
          if (!/TPS|frequen/i.test(message)) break;
          await sleep(6000 * (attempt + 1));
        }
      }
      if (raw) {
        const vehicle = buildHistoryVehicle(device, raw);
        if (vehicle) file.vehicles.push(vehicle);
        file.done.push(device.imei);
        totalVehicles += 1;
      } else if (skip) {
        file.done.push(device.imei);
      } else {
        failed += 1;
      }
      completed += 1;
      onProgress?.({
        day,
        daysDone: dayIndex,
        daysTotal: pending.length,
        vehiclesDone: eligible.length - todo.length + completed,
        vehiclesTotal: eligible.length
      });
      if (completed % 25 === 0) {
        file.builtAt = Date.now();
        await writeDay(file);
      }
    };

    // Algumas chamadas de percurso em paralelo: a resposta é grande e o limite da API é por taxa.
    await Promise.all(
      Array.from({ length: Math.min(DEVICE_CONCURRENCY, todo.length) }, async () => {
        while (nextIndex < todo.length && !timeUp()) {
          const device = todo[nextIndex];
          nextIndex += 1;
          await processDevice(device);
          await onTick?.();
          await sleep(DEVICE_GAP_MS);
        }
      })
    );

    const interrupted = nextIndex < todo.length;
    file.complete = failed === 0 && !interrupted;
    file.builtAt = Date.now();
    await writeDay(file);
    if (interrupted) return { days: dayIndex, vehicles: totalVehicles, interrupted: true };
  }

  await pruneOldDays();
  return { days: pending.length, vehicles: totalVehicles, interrupted: false };
}

export async function writeStatus(patch: Record<string, unknown>) {
  try {
    const current = (await getJson<Record<string, unknown>>(STATUS_KEY)) ?? {};
    await putJson(STATUS_KEY, { ...current, ...patch });
  } catch {
    // Status é informativo.
  }
}

export async function readStatus<T = Record<string, unknown>>() {
  return getJson<T>(STATUS_KEY);
}
