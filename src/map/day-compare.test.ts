import { expect, test } from "bun:test";
import type { Coordinate, Hotel, StopPoint } from "../types";
import { compareDays, type DayTrace } from "./day-compare";

type P = [number, number];
const BASE: P = [-4.22169, -44.77613]; // Base Bacabal
const AREA: P = [-3.95, -44.77613]; // ~30 km ao norte
const OUTRA_AREA: P = [-5.0, -45.5];
const at = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00-03:00`);
const D15 = "2026-12-15";
const D16 = "2026-12-16";
const D17 = "2026-12-17";

/** Pontos em linha reta, um a cada 5 min, de `from` a `to`. */
function line(from: P, to: P, t0: number, t1: number): Coordinate[] {
  const steps = Math.max(1, Math.round((t1 - t0) / 300_000));
  return Array.from({ length: steps + 1 }, (_, i) => ({
    latitude: from[0] + ((to[0] - from[0]) * i) / steps,
    longitude: from[1] + ((to[1] - from[1]) * i) / steps,
    timestamp: t0 + ((t1 - t0) * i) / steps,
    speed: 40
  }));
}
const stop = (place: P, from: number, to: number, extra: Partial<StopPoint> = {}): StopPoint => ({
  index: 0, kind: "stop", latitude: place[0], longitude: place[1], timestamp: from,
  durationMinutes: Math.round((to - from) / 60_000), stayMinutes: Math.round((to - from) / 60_000), label: "", title: "Parada", ...extra
});

/** Dia típico: sai de `from`, trabalha em `area` o dia todo e vai dormir em `sleep`. */
function day(d: string, from: P, area: P, sleep: P): DayTrace {
  const start = at(d, "07:00"), arrive = at(d, "08:00"), leave = at(d, "16:00"), end = at(d, "17:00");
  return {
    day: d,
    distanceKm: 61,
    route: [...line(from, area, start, arrive), ...line(area, area, arrive, leave), ...line(area, sleep, leave, end)],
    stops: [stop(area, arrive, leave)],
    workday: { start, end, minutes: 600 }
  };
}
const hotel = (name: string, place: P): Hotel => ({ id: name, name, brand: null, latitude: place[0], longitude: place[1] });

test("dormiu na base e voltou ao mesmo local: a prova é a mesma da Repetição de região", () => {
  const out = compareDays([day(D15, BASE, AREA, BASE), day(D16, BASE, AREA, BASE)], []);
  const [pair] = out.pairs;
  expect(pair).toMatchObject({ from: D15, to: D16, consecutive: true, verdict: "returned", slept: "base", minutes: [480, 480] });
  expect(pair.proof).toMatchObject({ leftAt: at(D15, "16:00"), baseAt: at(D15, "17:00"), backAt: at(D16, "08:00"), base: { name: "Bacabal" } });
  expect(pair.centerKm).toBeLessThan(0.1);
  // volta do dia 1 (~30 km) + ida do dia 2 (~30 km)
  expect(pair.proof!.km).toBeGreaterThan(55);
  expect(pair.proof!.km).toBeLessThan(65);
  expect(out.days[0]).toMatchObject({ bedLabel: "Base Bacabal", wakeLabel: "Base Bacabal" });
});

test("dormiu em hotel perto: é o mesmo local, sem volta à base", () => {
  const HOTEL: P = [-3.955, -44.7761];
  const out = compareDays([day(D15, BASE, AREA, HOTEL), day(D16, HOTEL, AREA, HOTEL)], [hotel("Avenida", HOTEL)]);
  expect(out.pairs[0]).toMatchObject({ verdict: "same", proof: null, slept: "hotel" });
  expect(out.days[0].bedLabel).toBe("Hotel Avenida");
});

test("o que é alojamento vem do histórico, quando ele é informado", () => {
  const days = [day(D15, BASE, AREA, BASE), day(D16, BASE, AREA, BASE)];
  expect(compareDays(days, [], [{ latitude: AREA[0], longitude: AREA[1] }]).pairs[0].verdict).toBe("changed");
});

test("áreas diferentes nos dois dias: mudou de local", () => {
  const out = compareDays([day(D15, BASE, AREA, BASE), day(D16, BASE, OUTRA_AREA, BASE)], []);
  expect(out.pairs[0].verdict).toBe("changed");
  expect(out.pairs[0].centerKm!).toBeGreaterThan(50);
});

test("indica o hotel mais próximo da área do segundo dia", () => {
  const perto: P = [-3.96, -44.78];
  const longe: P = [-4.2, -44.77];
  const out = compareDays([day(D15, BASE, AREA, BASE), day(D16, BASE, AREA, BASE)], [hotel("Longe", longe), hotel("Perto", perto)]);
  expect(out.pairs[0].hotelNear!.name).toBe("Perto");
  expect(out.pairs[0].hotelNear!.km).toBeLessThan(2);
});

test("dias que não são seguidos são comparados, mas avisam", () => {
  const out = compareDays([day(D15, BASE, AREA, BASE), day(D17, BASE, AREA, BASE)], []);
  expect(out.pairs[0]).toMatchObject({ consecutive: false, verdict: "same", proof: null });
});

test("dia sem parada de trabalho não é comparável", () => {
  const empty: DayTrace = { ...day(D16, BASE, OUTRA_AREA, BASE), stops: [] };
  const out = compareDays([day(D15, BASE, AREA, BASE), empty], []);
  expect(out.pairs[0]).toMatchObject({ proof: null, minutes: null, centerKm: null, verdict: "unknown" });
});

test("só considera parada de trabalho: base, posto, hotel, descanso, almoço e apoio ficam de fora", () => {
  const a = day(D15, BASE, AREA, BASE);
  const noisy: StopPoint[] = [
    ...a.stops,
    stop(OUTRA_AREA, at(D15, "09:00"), at(D15, "12:00"), { baseName: "Base X" }),
    stop(OUTRA_AREA, at(D15, "09:00"), at(D15, "12:00"), { isFuelStop: true }),
    stop(OUTRA_AREA, at(D15, "09:00"), at(D15, "12:00"), { isHotelStop: true }),
    stop(OUTRA_AREA, at(D15, "09:00"), at(D15, "12:00"), { rest: true }),
    stop(OUTRA_AREA, at(D15, "09:00"), at(D15, "12:00"), { meal: true }),
    stop(OUTRA_AREA, at(D15, "09:00"), at(D15, "12:00"), { support: true })
  ];
  const out = compareDays([{ ...a, stops: noisy }, day(D16, BASE, AREA, BASE)], []);
  expect(out.days[0].workStops.length).toBe(1);
  expect(out.pairs[0].verdict).toBe("returned");
});

test("um dia só, ou nenhum, não gera comparação", () => {
  expect(compareDays([day(D15, BASE, AREA, BASE)], []).pairs).toEqual([]);
  expect(compareDays([], []).days).toEqual([]);
});

test("os dias saem em ordem, mesmo escolhidos fora de ordem", () => {
  const out = compareDays([day(D16, BASE, AREA, BASE), day(D15, BASE, AREA, BASE)], []);
  expect(out.days.map((d) => d.day)).toEqual([D15, D16]);
  expect(out.pairs[0]).toMatchObject({ from: D15, to: D16 });
});

test("cada dia traz o resumo da operação, com a hora extra acima da carga do dia", () => {
  // terça 15/12: jornada de 600 min, uma parada de campo de 8h (08:00–16:00)
  const { days } = compareDays([day(D15, BASE, AREA, BASE)], []);
  expect(days[0].insight).toMatchObject({
    day: D15, workedMinutes: 600, fieldMinutes: 480, movingMinutes: 120, fuelStops: 0, scheduledMinutes: 510, overtimeMinutes: 90
  });
});

test("desvio entre a base e o local não entra nos km da volta", () => {
  const second = day(D16, BASE, AREA, BASE);
  // Antes do serviço, vai até outra cidade (~110 km) e volta.
  const [start, away, arrive] = [at(D16, "05:00"), at(D16, "06:30"), at(D16, "08:00")];
  second.route = [...line(BASE, OUTRA_AREA, start, away), ...line(OUTRA_AREA, AREA, away, arrive), ...second.route.filter((point) => point.timestamp > arrive)];
  second.workday!.start = start;
  const { days, pairs } = compareDays([day(D15, BASE, AREA, BASE), second], []);
  expect(days[1].outKm).toBeGreaterThan(200);
  expect(pairs[0].proof!.km).toBeLessThan(95);
});

test("trecho sem sinal conta ao menos a linha reta entre a base e o local", () => {
  const first = day(D15, BASE, AREA, BASE);
  const second = day(D16, BASE, AREA, BASE);
  second.route = second.route.map((point, index) => (index > 0 && index < 13 ? { ...point, gapBefore: true } : point));
  expect(compareDays([first, second], []).days[1].outKm).toBeLessThan(5);
  expect(compareDays([first, second], []).pairs[0].proof!.km).toBeGreaterThan(55);
});

test("a prova sai dos dias marcados pela regra, e não das marcas da tela", () => {
  const days = [day(D15, BASE, AREA, BASE), day(D16, BASE, AREA, BASE)];
  // Na tela, um posto ao lado da obra faz a parada virar abastecimento.
  const screen = days.map((item) => ({ ...item, stops: item.stops.map((stop) => ({ ...stop, isFuelStop: true })) }));
  expect(compareDays(screen, []).pairs[0].verdict).toBe("unknown");
  expect(compareDays(screen, [], undefined, days).pairs[0].verdict).toBe("returned");
});

test("a linha do dia e a lista de paradas contam o mesmo serviço, mesmo quando a regra não conhece o restaurante", () => {
  const rule = { ...day(D15, BASE, AREA, BASE), stops: [stop(AREA, at(D15, "08:00"), at(D15, "11:00")), stop(OUTRA_AREA, at(D15, "12:00"), at(D15, "12:30"))] };
  const screen = { ...rule, stops: [rule.stops[0], { ...rule.stops[1], meal: true }] };
  const [only] = compareDays([screen], [], undefined, [rule]).days;
  expect(only.moments.find((item) => item.mark === "site")!.text).toBe("1 parada de serviço, 3h00 no total");
  expect(only.stops.map((item) => item.kind)).toEqual(["service", "meal"]);
});
