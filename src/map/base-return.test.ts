import { expect, test } from "bun:test";
import type { Coordinate, StopPoint } from "../types";
import { baseReturn, sameSite, usualBeds } from "./base-return";
import type { DayTrace } from "./day-trace";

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
  expect(proof.site.latitude).toBeCloseTo(SITE[0], 2);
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

test("a obra anda ao longo da rede: a até 1 km continua sendo o mesmo local, e a saída é a do último ponto dela", () => {
  const north = (meters: number): P => [SITE[0] + meters / 111_320, SITE[1]];
  // MA-BCB-O006M, 16 e 17/12: pontos a 400, 500 e 1.000 m uns dos outros, dormindo na base.
  const proof = baseReturn(
    day(D1, [[north(0), "09:16", "11:10"], [north(400), "11:55", "12:23"], [north(0), "12:26", "16:51"], [north(980), "16:59", "17:19"], [BASE, "18:49", "23:59", { ...base, rest: true }]]),
    day(D2, [[BASE, "00:00", "08:00", { ...base, rest: true }], [north(420), "09:21", "10:30"], [north(520), "10:51", "14:56"], [north(1050), "17:29", "17:46"]])
  );
  expect(proof).toMatchObject({ leftAt: at(D1, "17:19"), baseAt: at(D1, "18:49"), backAt: at(D2, "09:21") });
});

test("almoço na própria obra e silêncio do rastreador não tiram a equipe do local", () => {
  // MA-STI-O001M, 09/12: a parada acaba às 11:48, mas o carro só saiu da obra às 17:38.
  const second = day(D2, [[BASE, "00:00", "08:00", { ...base, rest: true }], [SITE, "10:41", "11:48", { meal: true }]]);
  second.route.push({ latitude: SITE[0], longitude: SITE[1], timestamp: at(D2, "17:38"), speed: 0 });
  second.workday!.end = at(D2, "17:38");
  const proof = baseReturn(day(D1, [work, [BASE, "17:00", "23:00", { ...base, rest: true }]]), second);
  expect(proof).toMatchObject({ backAt: at(D2, "10:41"), minutes: [480, 417] });
});

test("passar pelo local na estrada não é voltar a ele", () => {
  const second = day(D2, [[BASE, "00:00", "07:00", { ...base, rest: true }], [SITE, "08:00", "08:03", { anchor: true }], [FAR, "09:00", "16:00"]]);
  expect(baseReturn(day(D1, [work, [BASE, "17:00", "23:00", { ...base, rest: true }]]), second)).toBeNull();
});

test("ficar alguns minutos na base vale mesmo sem parada registrada; cruzar a frente dela, não", () => {
  const through = (until: string) => {
    const first = day(D1, [work, [HOUSE, "18:30", "23:00", { rest: true }]]);
    first.route.splice(2, 0, ...["17:00", until].map((time) => ({ latitude: BASE[0], longitude: BASE[1], timestamp: at(D1, time), speed: 0 })));
    return baseReturn(first, day(D2, [[HOUSE, "00:00", "07:00", { rest: true }], work]));
  };
  expect(through("17:08")?.baseAt).toBe(at(D1, "17:00"));
  expect(through("17:01")).toBeNull();
});

test("alojamento é onde se dorme mais de uma noite; uma virada na obra não a transforma em casa", () => {
  const spot = ([latitude, longitude]: P) => ({ latitude, longitude });
  expect(usualBeds([spot(HOUSE), spot(SITE), spot(HOUSE)])).toEqual([spot(HOUSE), spot(HOUSE)]);
});

test("mesmo local sem volta à base não é prova, mas é o mesmo local", () => {
  const home: Visit = [HOUSE, "17:00", "23:00", { rest: true }];
  const [first, second] = [day(D1, [work, home]), day(D2, [work])];
  expect(baseReturn(first, second)).toBeNull();
  expect(sameSite(first, second)).toMatchObject({ minutes: [480, 480] });
  expect(sameSite(first, day(D2, [[FAR, "08:00", "16:00"]]))).toBeNull();
});
