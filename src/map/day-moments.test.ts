import { expect, test } from "bun:test";
import type { Coordinate, StopPoint } from "../types";
import { compareDays } from "./day-compare";
import { dayStops, positionAt, stopsTitle, type DayMoment } from "./day-moments";
import type { DayTrace } from "./day-trace";

type P = [number, number];
const BASE: P = [-4.22169, -44.77613]; // Base Bacabal
const SITE: P = [-3.95, -44.77613]; // ~30 km ao norte
const OTHER: P = [-5.0, -45.5];
const HOUSE: P = [-4.0, -44.95];
const [D1, D2, D3] = ["2026-12-14", "2026-12-15", "2026-12-16"];
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00-03:00`);

type Visit = [place: P, from: string, to: string, extra?: Partial<StopPoint>];
/** Um dia pelas permanências dele, da primeira à última. */
function day(d: string, visits: Visit[], workday: Partial<NonNullable<DayTrace["workday"]>> = {}): DayTrace {
  const route = visits.flatMap(([[latitude, longitude], from, to]): Coordinate[] => [from, to].map((time) => ({ latitude, longitude, timestamp: at(d, time), speed: 0 })));
  const stops = visits.filter(([, from, to]) => from !== to).map(([place, from, to, extra]): StopPoint => {
    const minutes = (at(d, to) - at(d, from)) / 60_000;
    return { index: 0, kind: "stop", latitude: place[0], longitude: place[1], timestamp: at(d, from), durationMinutes: minutes, stayMinutes: minutes, label: "", title: "", ...extra };
  });
  return { day: d, route, stops, distanceKm: 60, workday: { start: route[0].timestamp, end: route[route.length - 1].timestamp, minutes: 600, ...workday } };
}
const atBase = (time: string): Visit => [BASE, time, time];
const timeOf = (moment: DayMoment) => moment.points.map((point) => point.time).join(" às ");
const text = (moments: DayMoment[]) => moments.map((moment) => `${moment.mark} ${timeOf(moment)} ${moment.text}`);

test("o dia se lê do começo ao fim: de onde saiu, o tempo no local e onde terminou", () => {
  const typical = (d: string) => day(d, [atBase("07:00"), [SITE, "08:00", "16:00"], atBase("17:00")]);
  const { days } = compareDays([typical(D1), typical(D2), typical(D3)], []);
  for (const { moments } of days) {
    expect(moments.map((moment) => moment.mark)).toEqual(["base", "site", "base"]);
    expect(text(moments)[0]).toBe("base 07:00 começou na Base Bacabal");
    expect(text(moments)[1]).toMatch(/^site 08:00 às 16:00 .+, ficou 8h00$/);
    expect(text(moments)[2]).toBe("base 17:00 terminou na Base Bacabal");
  }
});

test("dormiu fora: a passagem pela base entra no dia e na hora em que aconteceu", () => {
  const first = day(D1, [atBase("07:00"), [SITE, "08:00", "16:00"], [HOUSE, "18:00", "18:00"]]);
  const second = day(D2, [[HOUSE, "06:00", "06:00"], [BASE, "07:00", "07:30", { baseName: "Base Bacabal" }], [SITE, "09:00", "15:00"], atBase("17:00")]);
  const { days } = compareDays([first, second], []);
  expect(days[0].moments.map((moment) => moment.mark)).toEqual(["base", "site", "other"]);
  expect(text(days[1].moments)[1]).toBe("base 07:00 passou na Base Bacabal");
  expect(days[1].moments.map((moment) => moment.mark)).toEqual(["other", "base", "site", "base"]);
});

test("dia em outro local mostra o serviço do dia, sem dizer que é o mesmo lugar", () => {
  const { days } = compareDays([day(D1, [atBase("07:00"), [SITE, "08:00", "16:00"], atBase("17:00")]), day(D2, [atBase("07:00"), [OTHER, "09:00", "11:00"], [OTHER, "13:00", "15:00"], atBase("17:00")])], []);
  expect(text(days[1].moments)[1]).toBe("site 09:00 às 15:00 2 paradas de serviço, 4h00 no total");
});

test("turno que vira a meia-noite", () => {
  const first = day(D1, [atBase("07:00"), [SITE, "20:00", "23:30"]], { end: at(D2, "00:00"), continues: true });
  const second = day(D2, [[SITE, "00:10", "02:00"], atBase("04:00")], { carried: true });
  const { days } = compareDays([first, second], []);
  expect(text(days[0].moments).at(-1)).toBe("other 24:00 seguiu depois da meia-noite");
  expect(text(days[1].moments)[0]).toBe("other 00:00 já vinha rodando");
});

test("hoje, com a jornada aberta, o fim é o último sinal", () => {
  const { days } = compareDays([day(D1, [atBase("07:00"), [SITE, "08:00", "16:00"]], { end: null })], []);
  expect(text(days[0].moments).at(-1)).toMatch(/^other 16:00 último sinal, /);
});

test("cada horário sabe onde o carro estava: na chegada e na saída podem ser pontos diferentes da obra", () => {
  const far: P = [SITE[0] + 0.007, SITE[1]]; // ~780 m adiante, na mesma obra
  const walk = (d: string) => day(d, [atBase("07:00"), [SITE, "08:00", "12:00"], [far, "12:20", "16:00"], atBase("17:00")]);
  const [first] = compareDays([walk(D1), walk(D2)], []).days;
  const [start, site, end] = first.moments;
  expect(start.points[0]).toMatchObject({ at: at(D1, "07:00"), latitude: BASE[0], label: "14/12 às 07:00, começou" });
  expect(site.points.map((point) => [point.time, point.latitude, point.label])).toEqual([["08:00", SITE[0], "14/12 às 08:00, chegou ao local"], ["16:00", far[0], "14/12 às 16:00, saiu do local"]]);
  expect(end.points[0]).toMatchObject({ latitude: BASE[0], label: "14/12 às 17:00, terminou" });
});

test("com o rastreador mudo, a posição é a da parada; sem parada, diz de que horário ela é", () => {
  const moving = day(D1, [atBase("07:00"), [SITE, "12:00", "12:00"], atBase("17:00")]);
  // 07:05 está perto de um ponto; 10:30 não: o mais próximo é o das 12:00, em outro lugar.
  expect(positionAt(moving, at(D1, "07:05"))).toMatchObject({ latitude: BASE[0], knownAt: null });
  expect(positionAt(moving, at(D1, "10:30"))).toMatchObject({ latitude: SITE[0], knownAt: at(D1, "12:00") });
  // Parado o tempo todo no mesmo lugar: não há dúvida de onde estava.
  const parked = day(D1, [atBase("07:00"), [SITE, "08:00", "16:00"], atBase("17:00")]);
  expect(positionAt(parked, at(D1, "11:00"))).toMatchObject({ latitude: SITE[0], knownAt: null });
  // Parada registrada além do último ponto do GPS.
  const silent = { ...parked, route: parked.route.slice(0, 3) };
  expect(positionAt(silent, at(D1, "15:00"))).toMatchObject({ latitude: SITE[0], knownAt: null });
  // Uma parada longe do ponto mais próximo vale mais do que ele.
  const late = { ...parked, route: parked.route.filter((point) => point.latitude === BASE[0]) };
  expect(positionAt(late, at(D1, "15:30"))).toMatchObject({ latitude: SITE[0], knownAt: null });
});

test("as paradas do dia: as de serviço e o almoço, na ordem, com até quando ficou", () => {
  const trace = day(D1, [
    atBase("07:00"), [SITE, "10:08", "10:35"], [SITE, "10:52", "12:22", { meal: true }], [SITE, "13:05", "14:32"],
    [BASE, "16:00", "16:40", { baseName: "Base Bacabal" }], [SITE, "16:50", "16:58"], atBase("17:00")
  ]);
  const stops = dayStops(trace);
  expect(stops.map((stop) => [stop.kind, stop.time, stop.until, stop.minutes])).toEqual([["service", "10:08", "10:35", 27], ["meal", "10:52", "12:22", 90], ["service", "13:05", "14:32", 87]]);
  expect(stops[2]).toMatchObject({ at: at(D1, "13:05"), latitude: SITE[0], label: "14/12 às 13:05, parada de serviço até 14:32" });
  expect(stops[1].label).toBe("14/12 às 10:52, almoço até 12:22");
  expect(stopsTitle(stops)).toBe("2 paradas de serviço e almoço");
  expect(stopsTitle(stops.slice(0, 1))).toBe("1 parada de serviço");
  expect(stopsTitle(stops.slice(1, 2))).toBe("Almoço");
});
