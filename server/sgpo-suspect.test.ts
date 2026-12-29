import { expect, test } from "bun:test";
import { planFeatures } from "../src/map/plan-areas";
import { planDeviation } from "../src/map/plan-deviation";
import type { PlannedWork } from "../src/types";
import { buildDayPlan, suspectChecker, type SgpoProgramacao } from "./sgpo";

let nextId = 1;
const item = (latitude: number | null, longitude: number | null, municipio: string | null = "SANTA INES"): SgpoProgramacao => ({
  id: nextId++,
  data: "2026-12-16",
  horario: null,
  periodo: null,
  status: "PROGRAMADA",
  tipo: null,
  categoria: null,
  equipe: "MA-BCB-O001M",
  pep: null,
  nota: null,
  municipio,
  alimentador: null,
  localizacao: latitude === null || longitude === null ? null : { latitude, longitude, origem: "obra" },
  pgs: [],
  reprogramadaParaId: null,
  atualizadoEm: ""
});
const santaInes = [item(-3.66, -45.38), item(-3.7, -45.3), item(-3.9, -45.2), item(-4.0, -45.27), item(-4.1, -45.25)];
const caxias = item(-4.972807, -43.1079705);

test("obra a centenas de km das outras do mesmo município é suspeita", () => {
  expect(suspectChecker([...santaInes, caxias])(caxias)).toBe(true);
});

test("obra perto das outras do município não é suspeita", () => {
  expect(suspectChecker([...santaInes, caxias])(santaInes[0])).toBe(false);
});

test("município grande: 100 km das outras ainda não é suspeita", () => {
  const borda = item(-4.85, -45.25);
  expect(suspectChecker([...santaInes, borda])(borda)).toBe(false);
});

test("o mesmo ponto errado repetido em várias equipes conta uma vez só na referência", () => {
  const repetidas = Array.from({ length: 12 }, () => item(-4.972807, -43.1079705));
  expect(suspectChecker([...santaInes, ...repetidas])(repetidas[0])).toBe(true);
});

test("com poucos locais conhecidos, vale a distância até a cidade", () => {
  const longe = item(-4.972807, -43.1079705, "BELA VISTA");
  const perto = item(-3.73, -45.28, "BELA VISTA");
  const check = suspectChecker([longe, perto]);
  expect([check(longe), check(perto)]).toEqual([true, false]);
});

test("com poucos locais e cidade fora da lista não dá para julgar", () => {
  const longe = item(-4.972807, -43.1079705, "SATUBINHA");
  expect(suspectChecker([longe])(longe)).toBe(false);
});

test("sem município ou sem coordenada não é suspeita", () => {
  const check = suspectChecker(santaInes);
  expect(check(item(-4.97, -43.1, null))).toBe(false);
  expect(check(item(null, null))).toBe(false);
});

test("o plano do dia marca a obra suspeita", () => {
  const items = [santaInes[0], caxias];
  const plan = buildDayPlan("2026-12-16", items, [], { lastSyncAt: null, lastError: null, updatedAt: null }, Date.now(), suspectChecker([...santaInes, caxias]));
  expect(plan.teams[0].works.map((work) => work.suspect ?? false)).toEqual([false, true]);
});

const work = (suspect: boolean): PlannedWork => ({
  id: 1, order: 1, time: null, status: "PROGRAMADA", kind: null, category: null, pep: null, note: null, city: "SANTA INES",
  latitude: -4.97, longitude: -43.1, points: [], ...(suspect ? { suspect } : {})
});

test("obra suspeita não ganha raio no mapa", () => {
  const team = { prefix: "T", vehicleId: "a", vehicleName: null, works: [work(true)] };
  expect(planFeatures([team], new Set(["a"]), "a")).toEqual({ areas: [], points: [] });
});

test("obra suspeita não conta no desvio da programação", () => {
  const route = [{ latitude: -3.66, longitude: -45.38, timestamp: 0, speed: 0 }];
  expect(planDeviation(route, [work(true)])).toEqual({ checked: 0, far: 0, maxMeters: null });
});
