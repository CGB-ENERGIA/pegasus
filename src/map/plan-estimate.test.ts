import { expect, test } from "bun:test";
import type { PlannedWork, StopPoint } from "../types";
import { estimateLocations, needsEstimate } from "./plan-estimate";
import { placeCenter } from "./place-name";

const work = (id: number, more: Partial<PlannedWork> = {}): PlannedWork => ({
  id, order: id, time: null, status: "CONCLUIDA", kind: null, category: "eme", pep: "EME", note: "1491692791", city: null, latitude: null, longitude: null, points: [], ...more
});
let clock = Date.parse("2026-12-18T08:00:00-03:00");
const stop = (minutes: number, latitude: number, longitude: number, more: Partial<StopPoint> = {}): StopPoint =>
  ({ index: 0, kind: "stop", latitude, longitude, timestamp: (clock += 3_600_000), durationMinutes: minutes, label: "", title: "", ...more });

const ALTO = placeCenter("ALTO ALEGRE DO MARANHAO")!;
const MATEUS = placeCenter("SAO MATEUS DO MARANHAO")!;
const at = (place: { latitude: number; longitude: number }, minutes: number, more: Partial<StopPoint> = {}) => stop(minutes, place.latitude, place.longitude, more);
const spot = (item: PlannedWork) => (item.latitude === null ? null : [item.latitude, item.longitude, item.estimated?.minutes]);

test("a cidade é achada pelo nome como o SGPO escreve", () => {
  expect(ALTO.latitude).toBeCloseTo(-4.2, 0);
  expect(placeCenter("OLHO D'AGUA DAS CUNHAS")).not.toBeNull();
  expect(placeCenter("CIDADE QUE NAO EXISTE")).toBeNull();
  expect(placeCenter(null)).toBeNull();
  // O SGPO às vezes deixa o "do Maranhão" de fora.
  expect(placeCenter("BELA VISTA")).toEqual(placeCenter("BELA VISTA DO MARANHAO"));
});

test("EME sem local vai para onde o carro mais ficou parado, marcada como estimada", () => {
  const [eme] = estimateLocations([work(1, { city: "ALTO ALEGRE DO MARANHAO" })], [stop(20, -4.5, -44.9), at(ALTO, 90)]);
  expect(eme).toMatchObject({ latitude: ALTO.latitude, longitude: ALTO.longitude, estimated: { minutes: 90, cityKm: 0 } });
});

test("voltar ao mesmo lugar soma o tempo", () => {
  const back = { latitude: ALTO.latitude + 0.0005, longitude: ALTO.longitude };
  const [eme] = estimateLocations([work(1)], [at(ALTO, 50), at(MATEUS, 80), at(back, 40)]);
  expect(spot(eme)).toEqual([ALTO.latitude, ALTO.longitude, 90]);
});

test("descanso, almoço, base e ponto de apoio não são o local da EME", () => {
  const off = [at(MATEUS, 500, { rest: true }), at(MATEUS, 90, { meal: true }), at(MATEUS, 300, { baseName: "Base Bacabal" }), at(MATEUS, 90, { support: true })];
  expect(spot(estimateLocations([work(1)], [...off, at(ALTO, 20)])[0])).toEqual([ALTO.latitude, ALTO.longitude, 20]);
  expect(spot(estimateLocations([work(1)], off)[0])).toBeNull();
});

test("perto de posto ou hotel só vale quando não há outra parada", () => {
  const hotel = at(MATEUS, 120, { isHotelStop: true });
  expect(spot(estimateLocations([work(1)], [hotel, at(ALTO, 30)])[0])?.[2]).toBe(30);
  expect(spot(estimateLocations([work(1)], [hotel])[0])?.[2]).toBe(120);
});

test("duas EMEs no dia: cada uma fica com a maior parada mais perto da cidade dela", () => {
  // MA-BCB-O002M em 18/12: 222 min em São Mateus e 104 em Alto Alegre.
  const works = [work(1, { city: "ALTO ALEGRE DO MARANHAO" }), work(2, { city: "SAO MATEUS DO MARANHAO" })];
  expect(estimateLocations(works, [at(MATEUS, 222), at(ALTO, 104)]).map((item) => item.estimated?.minutes)).toEqual([104, 222]);
  // Só parou numa das cidades: a outra continua sem local.
  expect(estimateLocations(works, [at(MATEUS, 222)]).map(spot)).toEqual([null, [MATEUS.latitude, MATEUS.longitude, 222]]);
  // Sem cidade informada: as maiores paradas, uma para cada.
  expect(estimateLocations([work(1), work(2)], [at(MATEUS, 30), at(ALTO, 60)]).map((item) => item.estimated?.minutes)).toEqual([60, 30]);
});

test("a parada que é de outra obra do dia não vira o local da EME", () => {
  const obra = work(1, { category: "obra", pep: "MA-1", city: "SAO MATEUS DO MARANHAO", latitude: MATEUS.latitude, longitude: MATEUS.longitude });
  const eme = work(2, { city: "ALTO ALEGRE DO MARANHAO" });
  expect(spot(estimateLocations([obra, eme], [at(MATEUS, 300), at(ALTO, 40)])[1])?.[2]).toBe(40);
  expect(spot(estimateLocations([obra, eme], [at(MATEUS, 300)])[1])).toBeNull();
  // Sem saber a cidade da EME, vale o raio da obra.
  expect(spot(estimateLocations([obra, work(2)], [at(MATEUS, 300), at(ALTO, 40)])[1])?.[2]).toBe(40);
});

test("sem saber onde fica a cidade da EME, não leva a parada da cidade de outra", () => {
  // MA-PDS-O001M em 18/12: Marajá do Sena não está na nossa lista de cidades, e as duas paradas foram em Lago da Pedra.
  const works = [work(1, { city: "CIDADE FORA DA LISTA" }), work(2, { city: "SAO MATEUS DO MARANHAO" })];
  const near = { latitude: MATEUS.latitude + 0.03, longitude: MATEUS.longitude };
  expect(estimateLocations(works, [at(MATEUS, 126), at(near, 41)]).map((item) => item.estimated?.minutes)).toEqual([undefined, 126]);
  expect(estimateLocations(works, [at(MATEUS, 126), at(ALTO, 41)]).map((item) => item.estimated?.minutes)).toEqual([41, 126]);
});

test("EME sem local mas com os pontos (PG) fica nos pontos do SGPO, não na estimativa", () => {
  const points = [{ code: "A", latitude: -5.7, longitude: -44.1 }, { code: "B", latitude: -5.72, longitude: -44.12 }];
  const [eme] = estimateLocations([work(1, { city: "FORTUNA", points })], [at(ALTO, 300)]);
  expect([eme.latitude, eme.longitude, eme.estimated]).toEqual([expect.closeTo(-5.71, 5), expect.closeTo(-44.11, 5), undefined]);
  expect(needsEstimate(work(1, { points }))).toBe(false);
  // Mesmo sem o carro ter parado em lugar nenhum.
  expect(estimateLocations([work(1, { points })], [])[0].latitude).not.toBeNull();
  // E a parada nela não vira o local da outra EME do dia.
  const other = estimateLocations([work(1, { points }), work(2)], [stop(300, -5.71, -44.11), at(ALTO, 20)])[1];
  expect(other.estimated?.minutes).toBe(20);
});

test("só mexe em EME sem local", () => {
  const obra = work(1, { category: "obra", pep: "MA-1" });
  const placed = work(2, { latitude: -4, longitude: -45 });
  const works = [obra, placed];
  expect(estimateLocations(works, [at(ALTO, 60)])).toBe(works);
  expect(estimateLocations([work(3)], [])[0].latitude).toBeNull();
});
