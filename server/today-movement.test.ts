import { expect, test } from "bun:test";
import type { DashboardData, Vehicle } from "../src/types";
import { TRUSTED_PER_ROUND, applyToday, pickCandidates, summarizeDay, type TodayCache } from "./today-movement";

const now = Date.parse("2026-12-16T18:00:00-03:00");
const min = 60_000;
const vehicle = (imei: string, km: number, lastUpdate = now - min) =>
  ({ id: imei, imei, distanceTodayKm: km, lastUpdate }) as unknown as Vehicle;
const dash = (vehicles: Vehicle[]) => ({ source: "trackceo", vehicles }) as unknown as DashboardData;
const cache = (vehicles: TodayCache["vehicles"], day = "2026-12-16"): TodayCache => ({ day, vehicles });
const entry = (km: number, checkedMinAgo: number, gpsMinAgo = checkedMinAgo) => ({
  km,
  movingMinutes: km ? 40 : 0,
  checkedAt: now - checkedMinAgo * min,
  gpsAt: now - gpsMinAgo * min
});

test("aparelho com km zerado pela TrackCEO recebe o km calculado pelo percurso", () => {
  const out = applyToday(dash([vehicle("a", 0)]), cache({ a: entry(28.3, 5) }), now).vehicles[0];
  expect(out.distanceTodayKm).toBe(28.3);
  expect(out.movingMinutes).toBe(40);
});

test("km da TrackCEO coerente com o percurso não é trocado; bem abaixo dele, vale o percurso", () => {
  const km = (odometer: number) => applyToday(dash([vehicle("a", odometer)]), cache({ a: entry(28.3, 5) }), now).vehicles[0];
  expect(km(27).distanceTodayKm).toBe(27);
  expect(km(27).distanceByGps).toBeUndefined();
  expect(km(60).distanceTodayKm).toBe(60);
  expect(km(12)).toMatchObject({ distanceTodayKm: 28.3, distanceByGps: true });
});

test("cálculo de ontem não vale hoje", () => {
  expect(applyToday(dash([vehicle("a", 0)]), cache({ a: entry(28.3, 5) }, "2026-12-15"), now).vehicles[0].distanceTodayKm).toBe(0);
});

test("consulta primeiro quem tem km zero e depois confere quem tem km; ignora sem sinal hoje e sem aparelho", () => {
  const ontem = Date.parse("2026-12-15T20:00:00-03:00");
  const list = [vehicle("d", 55), vehicle("a", 0), vehicle("b", 0, ontem), vehicle("", 0)];
  expect(pickCandidates(dash(list), cache({}), now)).toEqual(["a", "d"]);
});

test("nunca consultados vêm antes; depois os consultados há mais tempo", () => {
  const list = [vehicle("velho", 0), vehicle("novo", 0), vehicle("medio", 0)];
  expect(pickCandidates(dash(list), cache({ velho: entry(0, 60), medio: entry(0, 20) }), now)).toEqual(["novo", "velho", "medio"]);
});

test("sem sinal novo desde a última consulta não repete", () => {
  expect(pickCandidates(dash([vehicle("a", 0, now - 90 * min)]), cache({ a: entry(0, 60, 90) }), now)).toEqual([]);
});

test("parado há pouco é reconsultado após 5 min; quem já rodou, após 15", () => {
  const list = [vehicle("a", 0), vehicle("b", 28.3)];
  expect(pickCandidates(dash(list), cache({ a: entry(0, 7), b: entry(28.3, 7) }), now)).toEqual(["a"]);
  expect(pickCandidates(dash(list), cache({ a: entry(0, 3), b: entry(28.3, 16) }), now)).toEqual(["b"]);
});

test("hodômetro que confere com o percurso só é conferido de novo depois de uma hora", () => {
  const list = [vehicle("bom", 29)];
  expect(pickCandidates(dash(list), cache({ bom: entry(28.3, 40) }), now)).toEqual([]);
  expect(pickCandidates(dash(list), cache({ bom: entry(28.3, 61) }), now)).toEqual(["bom"]);
});

test("confere poucos hodômetros bons por rodada, para sobrar API a quem abre um veículo", () => {
  const good = Array.from({ length: 40 }, (_, index) => vehicle(`bom${index}`, 50));
  const picked = pickCandidates(dash([...good, vehicle("zerado", 0)]), cache({}), now);
  expect(picked[0]).toBe("zerado");
  expect(picked).toHaveLength(1 + TRUSTED_PER_ROUND);
});

test("percurso só conta como rodado se houve velocidade de deslocamento (oscilação do GPS parado não)", () => {
  const p = (speed: number) => ({ latitude: 0, longitude: 0, timestamp: 0, speed });
  expect(summarizeDay({ route: [p(0), p(2), p(0)], distanceKm: 0.9, movingMinutes: 3 })).toEqual({ km: 0, movingMinutes: 0 });
  expect(summarizeDay({ route: [p(0), p(42)], distanceKm: 28.3, movingMinutes: 40 })).toEqual({ km: 28.3, movingMinutes: 40 });
});
