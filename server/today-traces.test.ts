import { expect, test } from "bun:test";
import type { TodayCache } from "./today-movement";
import { onceEach, packRoute, readTrace, saveTraces, unpackRoute, type TraceIo } from "./today-traces";

const now = Date.parse("2026-12-16T18:00:00-03:00");
const min = 60_000;
const point = (index: number) => ({ latitude: -4.2 - index / 1000, longitude: -44.7, timestamp: now - (60 - index) * min, speed: 40 });
const route = [point(0), point(1), point(2)];
const entry = (km = 10) => ({ km, movingMinutes: 5, checkedAt: now, gpsAt: now - min });

function memoryIo() {
  const files = new Map<string, unknown>();
  const log: string[] = [];
  const io: TraceIo = {
    get: async <T,>(key: string) => (files.has(key) ? (structuredClone(files.get(key)) as T) : null),
    put: async (key, value) => {
      log.push(`put ${key}`);
      files.set(key, structuredClone(value));
    },
    del: async (key) => {
      log.push(`del ${key}`);
      files.delete(key);
    }
  };
  return { files, io, log };
}

test("percurso compactado volta igual", () => {
  expect(unpackRoute(packRoute(route))).toEqual(route);
});

test("vários percursos vão num arquivo só e cada veículo lê o seu, com a hora em que foi baixado", async () => {
  const { files, io } = memoryIo();
  const cache: TodayCache = { day: "2026-12-16", vehicles: { a: entry(), b: entry() } };
  await saveTraces(cache, { a: packRoute(route), b: packRoute(route.slice(1)) }, io, now);
  expect(files.size).toBe(1);
  expect(await readTrace(cache, "b", io, now)).toEqual({ day: "2026-12-16", route: route.slice(1), savedAt: now, gpsAt: now - min });
});

test("sem percurso guardado, de outro dia ou com arquivo já apagado: nada", async () => {
  const { files, io } = memoryIo();
  const cache: TodayCache = { day: "2026-12-16", vehicles: { a: entry(), b: entry() } };
  await saveTraces(cache, { a: packRoute(route) }, io, now);
  expect(await readTrace(cache, "b", io, now)).toBeNull();
  expect(await readTrace(cache, "x", io, now)).toBeNull();
  expect(await readTrace(cache, "a", io, now + 24 * 60 * min)).toBeNull();
  files.clear();
  expect(await readTrace(cache, "a", io, now)).toBeNull();
});

test("arquivo que ninguém mais usa é apagado, mas só depois de um tempo, para quem ainda está lendo", async () => {
  const { files, io } = memoryIo();
  const cache: TodayCache = { day: "2026-12-16", vehicles: { a: entry() } };
  await saveTraces(cache, { a: packRoute(route) }, io, now);
  const [first] = files.keys();
  await saveTraces(cache, { a: packRoute(route) }, io, now + min);
  expect(files.has(first)).toBe(true);
  await saveTraces(cache, {}, io, now + 10 * min);
  expect(files.has(first)).toBe(false);
  expect(files.size).toBe(1);
  expect(await readTrace(cache, "a", io, now)).not.toBeNull();
});

test("arquivos de ontem são apagados quando o dia vira", async () => {
  const { files, io } = memoryIo();
  const cache: TodayCache = { day: "2026-12-16", vehicles: { a: entry() } };
  await saveTraces(cache, { a: packRoute(route) }, io, now);
  const next: TodayCache = { day: "2026-12-17", vehicles: {}, files: cache.files };
  await saveTraces(next, {}, io, now + 7 * 60 * min);
  expect(files.size).toBe(0);
  expect(next.files).toEqual([]);
});

test("se a gravação falhar, o percurso anterior continua valendo", async () => {
  const { io } = memoryIo();
  const cache: TodayCache = { day: "2026-12-16", vehicles: { a: entry() } };
  await saveTraces(cache, { a: packRoute(route) }, io, now);
  const broken: TraceIo = { ...io, put: async () => { throw new Error("fora do ar"); } };
  await saveTraces(cache, { a: packRoute(route.slice(1)) }, broken, now + min);
  expect((await readTrace(cache, "a", io, now))?.route).toEqual(route);
});

test("o mesmo lote pedido por vários veículos é lido uma vez", async () => {
  let reads = 0;
  const io = onceEach({ get: async <T,>() => { reads += 1; return { ok: true } as T; }, put: async () => undefined, del: async () => undefined });
  expect(await Promise.all([io.get("a"), io.get("a"), io.get("b")])).toHaveLength(3);
  expect(reads).toBe(2);
});
