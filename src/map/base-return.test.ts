import { expect, test } from "bun:test";
import type { Coordinate, StopPoint } from "../types";
import { baseReturn } from "./base-return";
import type { DayTrace } from "./day-compare";

type P = [number, number];
const BASE: P = [-4.22169, -44.77613]; // Base Bacabal
const SITE: P = [-3.95, -44.77613]; // ~30 km ao norte
const NEAR: P = [-3.9518, -44.77613]; // 200 m do local
const FAR: P = [-3.9608, -44.77613]; // 1,2 km do local
const HOUSE: P = [-4.0, -44.9];
const [D1, D2] = ["2026-12-15", "2026-12-16"];
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00-03:00`);

type Visit = [place: P, from: string, to: string, extra?: Partial<StopPoint>];
/** Um dia pelas paradas dele; o trajeto liga uma à outra em linha reta. */
function day(d: string, visits: Visit[]): DayTrace {
  const stops = visits.map(([place, from, to, extra]): StopPoint => {
    const minutes = (at(d, to) - at(d, from)) / 60_000;
    return { index: 0, kind: "stop", latitude: place[0], longitude: place[1], timestamp: at(d, from), durationMinutes: minutes, stayMinutes: minutes, label: "", title: "", ...extra };
  });
  const route = visits.flatMap(([[latitude, longitude], from, to]): Coordinate[] => [
    { latitude, longitude, timestamp: at(d, from), speed: 0 },
    { latitude, longitude, timestamp: at(d, to), speed: 0 }
  ]);
  return { day: d, route, stops, workday: { start: route[0].timestamp, end: route[route.length - 1].timestamp, minutes: 600 }, distanceKm: 60 };
}
const base = { baseName: "Base Bacabal" };
const work: Visit = [SITE, "08:00", "16:00"];

test("trabalhou no local, parou na base e voltou ao mesmo local: a prova traz os horários e os km", () => {
  const proof = baseReturn(day(D1, [work, [BASE, "17:00", "17:30", base], [HOUSE, "18:30", "23:00", { rest: true }]]), day(D2, [[HOUSE, "00:00", "07:00", { rest: true }], [NEAR, "08:30", "15:00"]]))!;
  expect(proof).toMatchObject({ leftAt: at(D1, "16:00"), baseAt: at(D1, "17:00"), backAt: at(D2, "08:30"), base: { name: "Bacabal" }, minutes: [480, 390] });
  expect(proof.site.latitude).toBeCloseTo(NEAR[0], 3);
  expect(proof.km).toBeGreaterThan(58);
  expect(proof.km).toBeLessThan(80);
});

test("dormiu na base sem parada registrada: o fim do dia nela vale", () => {
  const proof = baseReturn(day(D1, [work, [BASE, "17:00", "17:00", { kind: "end", anchor: true }]]), day(D2, [[BASE, "07:00", "07:00", { kind: "start", anchor: true }], work]));
  expect(proof).toMatchObject({ leftAt: at(D1, "16:00"), baseAt: at(D1, "17:00") });
});

test("passar na base no dia seguinte, antes de voltar ao local, também vale", () => {
  const proof = baseReturn(day(D1, [work, [HOUSE, "17:00", "23:00", { rest: true }]]), day(D2, [[HOUSE, "00:00", "06:30", { rest: true }], [BASE, "07:00", "07:40", base], [SITE, "09:00", "15:00"]]));
  expect(proof?.baseAt).toBe(at(D2, "07:00"));
});

test("sem base no meio não há prova, nem quando a base veio antes de sair do local ou depois de voltar", () => {
  const home: Visit = [HOUSE, "17:00", "23:00", { rest: true }];
  expect(baseReturn(day(D1, [work, home]), day(D2, [work]))).toBeNull();
  expect(baseReturn(day(D1, [[BASE, "06:30", "07:00", base], work, home]), day(D2, [work, [BASE, "17:00", "18:00", base], home]))).toBeNull();
});

test("outro ponto da mesma região não é o mesmo local", () => {
  expect(baseReturn(day(D1, [work, [BASE, "17:00", "18:00", base]]), day(D2, [[FAR, "08:00", "16:00"]]))).toBeNull();
});

test("parada rápida não é trabalho: precisa de tempo no local nos dois dias", () => {
  expect(baseReturn(day(D1, [work, [BASE, "17:00", "18:00", base]]), day(D2, [[SITE, "08:00", "08:20"], [FAR, "09:00", "16:00"]]))).toBeNull();
  // Duas idas ao local no mesmo dia somam.
  expect(baseReturn(day(D1, [work, [BASE, "17:00", "18:00", base]]), day(D2, [[SITE, "08:00", "08:20"], [FAR, "09:00", "12:00"], [SITE, "13:00", "13:20"]]))).not.toBeNull();
});

test("meia hora nos dois dias pode ser almoço: um deles precisa de ao menos uma hora", () => {
  const short = (end: string) => baseReturn(day(D1, [[SITE, "11:30", "12:05"], [BASE, "17:00", "18:00", base]]), day(D2, [[SITE, "11:30", end]]));
  expect(short("12:10")).toBeNull();
  expect(short("12:40")).not.toBeNull();
});

test("casa ou alojamento da equipe não é local de trabalho", () => {
  const sleeps = [{ latitude: SITE[0], longitude: SITE[1] }];
  expect(baseReturn(day(D1, [work, [BASE, "17:00", "18:00", base]]), day(D2, [work]), sleeps)).toBeNull();
});

test("só vale entre dias seguidos", () => {
  expect(baseReturn(day(D1, [work, [BASE, "17:00", "18:00", base]]), day("2026-12-17", [work]))).toBeNull();
});
