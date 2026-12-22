import { expect, test } from "bun:test";
import type { Coordinate, Hotel, StopPoint } from "../src/types";
import { inPeriod, rankRepetition, type VehicleDays } from "./repetition";

type P = [number, number];
const BASE: P = [-4.22169, -44.77613]; // Base Bacabal
const AREA: P = [-3.95, -44.77613]; // ~30 km ao norte
const OUTRA: P = [-5.0, -45.5];
// 1,2 km da área: longe o bastante para a parada de trabalho não virar parada de hotel.
const HOTEL: P = [-3.9608, -44.77613];
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00-03:00`);

function line(from: P, to: P, t0: number, t1: number): Coordinate[] {
  const steps = Math.max(1, Math.round((t1 - t0) / 300_000));
  return Array.from({ length: steps + 1 }, (_, i) => ({
    latitude: from[0] + ((to[0] - from[0]) * i) / steps,
    longitude: from[1] + ((to[1] - from[1]) * i) / steps,
    timestamp: t0 + ((t1 - t0) * i) / steps,
    speed: 40
  }));
}
const stop = (place: P, from: number, to: number): StopPoint => ({
  index: 0, kind: "stop", latitude: place[0], longitude: place[1], timestamp: from,
  durationMinutes: Math.round((to - from) / 60_000), stayMinutes: Math.round((to - from) / 60_000), label: "", title: "Parada"
});
/** Sai de `from` às 07h, trabalha em `area` até 16h e vai dormir em `sleep`. */
function raw(d: string, from: P, area: P, sleep: P) {
  const [a, b, c, e] = [at(d, "07:00"), at(d, "08:00"), at(d, "16:00"), at(d, "17:00")];
  const start: StopPoint = { index: 1, kind: "start", latitude: from[0], longitude: from[1], timestamp: a, durationMinutes: 0, label: "1", title: "Início" };
  return { day: d, distanceKm: 61, route: [...line(from, area, a, b), ...line(area, area, b, c), ...line(area, sleep, c, e)], stops: [start, stop(area, b, c)] };
}
const vehicle = (plate: string, days: ReturnType<typeof raw>[]): VehicleDays => ({ id: plate, plate, name: `${plate} · MA-TST`, days });
const hotel = (place: P): Hotel => ({ id: "h", name: "Avenida", brand: null, latitude: place[0], longitude: place[1] });
const D = ["2026-12-14", "2026-12-15", "2026-12-16"];

test("equipe que voltou à base e ao mesmo local em dias seguidos entra, com os km e os horários de cada volta", () => {
  const rows = rankRepetition([vehicle("AAA1A11", D.map((d) => raw(d, BASE, AREA, BASE)))], []);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ plate: "AAA1A11", days: 3 });
  expect(rows[0].pairs.map((p) => [p.from, p.to, p.base.label])).toEqual([[D[0], D[1], "Base Bacabal"], [D[1], D[2], "Base Bacabal"]]);
  for (const pair of rows[0].pairs) {
    expect(pair.shuttleKm).toBeGreaterThan(55);
    expect(pair.shuttleKm).toBeLessThan(65);
  }
  expect(rows[0].pairs[0]).toMatchObject({ leftAt: at(D[0], "16:00"), baseAt: at(D[0], "17:00"), backAt: at(D[1], "08:00") });
  expect(rows[0].pairs[0].days).toEqual([
    { startAt: at(D[0], "07:00"), start: { label: "Base Bacabal", base: true }, arriveAt: at(D[0], "08:00"), leaveAt: at(D[0], "16:00"), endAt: at(D[0], "17:00"), end: { label: "Base Bacabal", base: true }, minutes: 480 },
    { startAt: at(D[1], "07:00"), start: { label: "Base Bacabal", base: true }, arriveAt: at(D[1], "08:00"), leaveAt: at(D[1], "16:00"), endAt: at(D[1], "17:00"), end: { label: "Base Bacabal", base: true }, minutes: 480 }
  ]);
  expect(rows[0].pairs[0].kmBack + rows[0].pairs[0].kmOut).toBeCloseTo(rows[0].pairs[0].shuttleKm, 1);
});

test("equipe que mudou de região a cada dia não entra", () => {
  const rows = rankRepetition([vehicle("BBB2B22", [raw(D[0], BASE, AREA, BASE), raw(D[1], BASE, OUTRA, BASE)])], []);
  expect(rows).toEqual([]);
});

test("repetiu o local sem voltar à base (hotel ou outro lugar): não entra", () => {
  expect(rankRepetition([vehicle("CCC3C33", [raw(D[0], BASE, AREA, HOTEL), raw(D[1], HOTEL, AREA, HOTEL)])], [hotel(HOTEL)])).toEqual([]);
  expect(rankRepetition([vehicle("GGG7G77", [raw(D[0], OUTRA, AREA, OUTRA), raw(D[1], OUTRA, AREA, OUTRA)])], [])).toEqual([]);
});

test("veículo com um dia só, ou sem percurso, não entra", () => {
  expect(rankRepetition([vehicle("DDD4D44", [raw(D[0], BASE, AREA, BASE)])], [])).toEqual([]);
  expect(rankRepetition([vehicle("EEE5E55", [{ day: D[0], distanceKm: 0, route: [], stops: [] }, raw(D[1], BASE, AREA, BASE)])], [])).toEqual([]);
});

test("ordena por mais deslocamento entre a base e o local", () => {
  const far: P = [-3.5, -44.77613]; // ~80 km ao norte
  const rows = rankRepetition(
    [
      vehicle("PERTO11", D.map((d) => raw(d, BASE, AREA, BASE))),
      vehicle("LONGE22", D.map((d) => raw(d, BASE, far, BASE)))
    ],
    []
  );
  expect(rows.map((row) => row.plate)).toEqual(["LONGE22", "PERTO11"]);
});

test("só conta troca entre dias seguidos", () => {
  const rows = rankRepetition([vehicle("FFF6F66", [raw(D[0], BASE, AREA, BASE), raw(D[2], BASE, AREA, BASE)])], []);
  expect(rows).toEqual([]);
});

test("cada volta diz a base e a cidade do local", () => {
  const [row] = rankRepetition([vehicle("FFF6F66", [raw(D[0], BASE, AREA, BASE), raw(D[1], BASE, AREA, BASE)])], []);
  const [pair] = row.pairs;
  expect(pair.base.latitude).toBeCloseTo(BASE[0], 2);
  expect(pair.site.latitude).toBeCloseTo(AREA[0], 2);
  expect(pair.site.label).toMatch(/km de|^[A-Z]/);
});

test("a volta conta no dia em que a equipe voltou, mesmo tendo saído do local na véspera do período", () => {
  const rows = rankRepetition([vehicle("FFF6F66", D.map((d) => raw(d, BASE, AREA, BASE)))], []);
  expect(inPeriod(rows, [D[1], D[2]])[0].pairs.map((pair) => pair.to)).toEqual([D[1], D[2]]);
  expect(inPeriod(rows, [D[2]])[0].pairs.map((pair) => pair.to)).toEqual([D[2]]);
  expect(inPeriod(rows, ["2026-12-20"])).toEqual([]);
});
