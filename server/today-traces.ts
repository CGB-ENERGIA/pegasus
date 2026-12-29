import type { Coordinate } from "../src/types";
import type { TodayCache } from "./today-movement";

/**
 * Percursos de hoje que a tarefa agendada já baixou para calcular o km. Ficam guardados em lotes, para que abrir
 * um veículo mostre a rota na hora em vez de pedir de novo à TrackCEO (que sustenta ~1 chamada/s na conta toda).
 */

/** [latitude, longitude, segundos, km/h] */
export type PackedPoint = [number, number, number, number];

/** Onde está o percurso de um veículo, quando foi baixado e até que sinal de GPS ele vai. */
export interface TraceRef {
  file: string;
  at: number;
  gpsAt: number;
}

export interface TraceIo {
  get<T>(key: string): Promise<T | null>;
  put(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

/** Quem leu o índice há pouco ainda pode pedir um lote que acabou de ser trocado. */
const KEEP_UNUSED_MS = 5 * 60_000;
const PREFIX = "cache/today-traces/";

export const packRoute = (route: Coordinate[]): PackedPoint[] =>
  route.map((point) => [point.latitude, point.longitude, point.timestamp / 1000, point.speed]);

export const unpackRoute = (points: PackedPoint[]): Coordinate[] =>
  points.map(([latitude, longitude, seconds, speed]) => ({ latitude, longitude, timestamp: seconds * 1000, speed }));

const createdAt = (file: string) => Number(file.slice(PREFIX.length).split("-")[0]) || 0;

/** Grava os percursos do lote e aponta os veículos para ele; apaga lotes que ninguém mais usa. Altera `cache`. */
export async function saveTraces(cache: TodayCache, batch: Record<string, PackedPoint[]>, io: TraceIo, now: number) {
  const files = cache.files ?? [];
  const imeis = Object.keys(batch).filter((imei) => cache.vehicles[imei]);
  if (imeis.length) {
    const file = `${PREFIX}${now}-${crypto.randomUUID().slice(0, 8)}.json`;
    try {
      await io.put(file, Object.fromEntries(imeis.map((imei) => [imei, batch[imei]])));
      files.push(file);
      for (const imei of imeis) {
        const { checkedAt, gpsAt } = cache.vehicles[imei];
        cache.vehicles[imei].trace = { file, at: checkedAt, gpsAt };
      }
    } catch {
      // Sem gravar agora: o percurso anterior continua valendo.
    }
  }
  const used = new Set(Object.values(cache.vehicles).map((entry) => entry.trace?.file));
  const unused = files.filter((file) => !used.has(file) && now - createdAt(file) > KEEP_UNUSED_MS);
  const removed = await Promise.all(unused.map((file) => io.del(file).then(() => file, () => null)));
  cache.files = files.filter((file) => !removed.includes(file));
}

/** Leitura em que cada arquivo é buscado uma vez só, mesmo pedido por vários ao mesmo tempo. */
export function onceEach(io: TraceIo): TraceIo {
  const files = new Map<string, Promise<unknown>>();
  return {
    ...io,
    get: <T>(key: string) => {
      if (!files.has(key)) files.set(key, io.get<T>(key));
      return files.get(key) as Promise<T | null>;
    }
  };
}

/** Percurso guardado de hoje, ou null se não há. */
export async function readTrace(cache: TodayCache, imei: string, io: TraceIo, now: number) {
  const ref = cache.vehicles[imei]?.trace;
  if (!ref || cache.day !== new Date(now - 3 * 3600_000).toISOString().slice(0, 10)) return null;
  const points = (await io.get<Record<string, PackedPoint[]>>(ref.file))?.[imei];
  return points ? { day: cache.day, route: unpackRoute(points), savedAt: ref.at, gpsAt: ref.gpsAt } : null;
}
