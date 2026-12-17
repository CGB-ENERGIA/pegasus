import { expect, test } from "bun:test";
import type { PlannedWork, StopPoint } from "../types";
import { annotateStopsWithPlan } from "./plan-stops";

const OBRA = { latitude: -3.7313, longitude: -45.2667 };
/** ~1,1 km por 0,01° de latitude. */
const north = (km: number) => ({ latitude: OBRA.latitude + km / 111, longitude: OBRA.longitude });
const work = (extra: Partial<PlannedWork> = {}): PlannedWork => ({
  id: 1, order: 1, time: "08:00", status: "programada", kind: null, category: null, pep: null, note: null,
  city: "Santa Inês", ...OBRA, points: [], ...extra
});
const stop = (place: { latitude: number; longitude: number }, extra: Partial<StopPoint> = {}): StopPoint => ({
  index: 0, kind: "stop", ...place, timestamp: 0, durationMinutes: 60, label: "", title: "Parada", ...extra
});
const classify = (stops: StopPoint[], works: PlannedWork[] | null) =>
  annotateStopsWithPlan(stops, works).map((s) => (s.plan ? (s.plan.inside ? "na" : "fora") : "-"));

test("dentro do raio da obra (3 km) é na programação; além dele, fora", () => {
  expect(classify([stop(north(0.2)), stop(north(2.8)), stop(north(3.4)), stop(north(12))], [work()])).toEqual(["na", "na", "fora", "fora"]);
});

test("guarda a distância até a obra mais próxima", () => {
  const [out] = annotateStopsWithPlan([stop(north(12))], [work({ id: 2, ...north(30) }), work()]);
  expect(Math.round(out.plan!.distanceM / 1000)).toBe(12);
});

test("o raio cresce para cobrir os pontos da obra, igual ao desenhado no mapa", () => {
  const points = [{ code: "PG1", ...north(6) }];
  expect(classify([stop(north(6.3)), stop(north(7))], [work({ points })])).toEqual(["na", "fora"]);
});

test("perto de qualquer uma das obras do dia conta", () => {
  expect(classify([stop(north(20.5))], [work(), work({ id: 2, ...north(20) })])).toEqual(["na"]);
});

test("sem programação, ou só com coordenada suspeita ou vazia, não classifica", () => {
  expect(classify([stop(north(12))], null)).toEqual(["-"]);
  expect(classify([stop(north(12))], [])).toEqual(["-"]);
  expect(classify([stop(north(12))], [work({ suspect: true })])).toEqual(["-"]);
  expect(classify([stop(north(12))], [work({ latitude: null, longitude: null })])).toEqual(["-"]);
});

test("se alguma obra do dia não tem local confiável, não acusa 'fora'; o que está perto continua 'na'", () => {
  expect(classify([stop(north(0.2)), stop(north(12))], [work(), work({ id: 2, latitude: null, longitude: null })])).toEqual(["na", "-"]);
});

test("descanso, almoço, base, posto, hotel e ponto de relatório não são classificados", () => {
  const far = north(12);
  const stops = [
    stop(far, { rest: true }), stop(far, { meal: true }), stop(far, { baseName: "Base" }),
    stop(far, { isFuelStop: true }), stop(far, { isHotelStop: true }), stop(far, { anchor: true }),
    stop(far, { kind: "end" })
  ];
  expect(classify(stops, [work()])).toEqual(["-", "-", "-", "-", "-", "-", "-"]);
});
