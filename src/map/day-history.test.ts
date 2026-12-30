import { expect, test } from "bun:test";
import type { StopPoint } from "../types";
import type { TimelineItem } from "./history-timeline";
import type { TimelineEntry } from "./last-signal";
import { dayHistory, type HistoryPlace, type HistoryRow, type HistoryTrip } from "./day-history";

const DAY = "2026-12-21";
const at = (clock: string, day = DAY) => Date.parse(`${day}T${clock}:00-03:00`);
const point = (kind: StopPoint["kind"], clock: string, durationMinutes = 0, extra: Partial<StopPoint> = {}): StopPoint =>
  ({ index: 0, kind, latitude: -4.3, longitude: -45, timestamp: at(clock), durationMinutes, label: "", title: "", ...extra });
const event = (role: TimelineItem["role"], value: StopPoint, number: number | null = null): TimelineEntry => ({ kind: "event", item: { point: value, role, number } });
const leg = (from: string, to: string, km: number, onlyLeg = false): TimelineEntry => ({ kind: "leg", from: at(from), to: at(to), km, onlyLeg });
const jump = (clock: string, meters: number) => event("jump", point("jump", clock, 0, { anchor: true, jumpMeters: meters }));

const TZ = "America/Fortaleza";
const names = { base: () => null, hotel: () => null, place: () => "a 11 km de Bom Lugar" };
const workday = { start: at("08:56"), end: at("19:14"), minutes: 618 };
// SNX2B54 em 21/12, como o servidor devolve.
const entries: TimelineEntry[] = [
  event("rest", point("stop", "12:20", 537, { timestamp: at("12:20", "2026-12-20"), stayMinutes: 1236, rest: true, baseName: "Base Bacabal" })),
  event("start", point("start", "08:56")),
  leg("08:56", "09:34", 26.1),
  event("stop", point("stop", "09:34", 16, { plan: { inside: false, distanceM: 25_200 } }), 1),
  jump("09:50", 9590),
  leg("09:50", "10:32", 17.1),
  event("stop", point("stop", "10:32", 396, { plan: { inside: true, distanceM: 350 } }), 2),
  jump("17:44", 6118),
  leg("17:08", "18:01", 13.8),
  event("stop", point("stop", "18:01", 52), 3),
  jump("18:53", 24_571),
  leg("18:53", "19:14", 8.2),
  event("end", point("end", "19:14")),
  event("rest", point("stop", "19:14", 286, { rest: true, baseName: "Base Bacabal" }))
];
const build = (over: Partial<Parameters<typeof dayHistory>[0]> = {}) => dayHistory({ entries, workday, idle: false, now: at("23:00"), timeZone: TZ, names, ...over });
const places = (rows: HistoryRow[]) => rows.filter((row): row is HistoryPlace => row.kind === "place");
const trips = (rows: HistoryRow[]) => rows.filter((row): row is HistoryTrip => row.kind === "trip");

test("parado é a soma das paradas de trabalho, não só a maior", () => {
  expect(build().parked).toEqual({ minutes: 464, count: 3 });
});

test("o salto de GPS entra no trecho em que aconteceu: ida e volta fecham", () => {
  const { rows } = build();
  expect(rows.map((row) => row.kind)).toEqual(["place", "trip", "place", "trip", "place", "trip", "place", "trip", "place"]);
  expect(trips(rows).map((row) => [Number(row.km.toFixed(1)), row.minutes, Number(row.lostKm.toFixed(1))])).toEqual([[26.1, 38, 0], [26.7, 42, 9.6], [19.9, 53, 6.1], [32.8, 21, 24.6]]);
  const total = trips(rows).map((row) => row.km);
  expect(total[0] + total[1]).toBeCloseTo(52.8, 1);
  expect(total[2] + total[3]).toBeCloseTo(52.7, 1);
});

test("cada lugar diz onde foi, o que foi e quanto durou", () => {
  const [start, first, second, third] = places(build({ names: { ...names, base: (p) => (p.timestamp === workday.start ? "Base Bacabal" : null) } }).rows);
  expect(start).toMatchObject({ time: "08:56", title: "Base Bacabal", note: "Saiu para o trabalho", duration: null });
  expect(first).toMatchObject({ time: "09:34", title: "A 11 km de Bom Lugar", note: "Ponto 1 · Fora da programação, a 25,2 km da obra mais próxima", duration: "16 min", tone: "offPlan" });
  expect(second).toMatchObject({ note: "Ponto 2 · Na programação, a 350 m da obra", duration: "6h36", tone: "onPlan" });
  expect(third).toMatchObject({ note: "Ponto 3", duration: "52 min", tone: "field" });
});

test("o descanso fica fora da linha do dia, em duas frases", () => {
  expect([build().before, build().after]).toEqual(["Base Bacabal, 20/12 · 12:20 às 21/12 · 08:56", "Base Bacabal, desde 19:14"]);
});

test("a barra segue a ordem do dia e soma a jornada", () => {
  const { bar } = build();
  expect(bar.map((part) => [part.tone, part.minutes])).toEqual([["moving", 38], ["offPlan", 16], ["moving", 42], ["onPlan", 396], ["moving", 53], ["field", 52], ["moving", 21]]);
  expect(bar.reduce((sum, part) => sum + part.minutes, 0)).toBe(618);
});

test("salto impossível não vira quilômetro rodado", () => {
  // 200 km em 10 minutos: erro de posição, não estrada.
  const [trip] = trips(build({ entries: [event("start", point("start", "08:00")), jump("08:05", 200_000), leg("08:00", "08:10", 5), event("end", point("end", "08:10"))] }).rows);
  expect(trip).toMatchObject({ km: 5, lostKm: 0, glitchKm: 200 });
});

test("salto rápido demais, mas que explica a mudança de lugar, conta: o errado é o horário", () => {
  // RZR5J07 em 21/12: de Santa Inês a Bela Vista, 14,7 km registrados no mesmo minuto.
  const list = [
    event("stop", point("stop", "14:11", 29, { latitude: -3.66, longitude: -45.38 }), 6),
    jump("14:40", 14_700),
    event("stop", point("stop", "14:40", 205, { latitude: -3.738, longitude: -45.255 }), 7)
  ];
  const [trip] = trips(build({ entries: list }).rows);
  expect(trip).toMatchObject({ km: 14.7, lostKm: 14.7, glitchKm: 0, timeUnsure: true });
  expect(trips(build().rows).some((row) => row.timeUnsure)).toBe(false);
});

test("salto sem nenhum trecho medido ainda aparece como deslocamento", () => {
  const [trip] = trips(build({ entries: [event("start", point("start", "08:00")), jump("08:30", 20_000), event("stop", point("stop", "08:40", 30), 1)] }).rows);
  expect(trip).toMatchObject({ km: 20, lostKm: 20, minutes: 40 });
});

test("almoço, base, posto e hotel dizem o que são; almoço não conta como parado", () => {
  const list = [
    event("stop", point("stop", "12:00", 107, { meal: true }), 1),
    event("stop", point("stop", "14:00", 30, { baseName: "Base Santa Inês" }), 2),
    event("stop", point("stop", "15:00", 20, { isFuelStop: true, fuelStationName: "Ipiranga", fuelLiters: 42.5 }), 3),
    event("stop", point("stop", "16:00", 25, { isHotelStop: true, hotelName: "Hotel Central" }), 4),
    event("stop", point("stop", "17:00", 25, { support: true }), 5)
  ];
  const day = build({ entries: list });
  expect(places(day.rows).map((row) => [row.title, row.note, row.tone])).toEqual([
    ["A 11 km de Bom Lugar", "Ponto 1 · Almoço, fora da jornada", "meal"],
    ["Base Santa Inês", "Ponto 2 · Na base", "base"],
    ["Posto Ipiranga", "Ponto 3 · Abasteceu 42,5 L", "fuel"],
    ["Hotel Central", "Ponto 4 · No hotel", "hotel"],
    ["A 11 km de Bom Lugar", "Ponto 5 · Ponto de apoio", "support"]
  ]);
  expect(day.parked).toEqual({ minutes: 100, count: 4 });
});

test("o almoço num lugar conhecido leva o nome dele, e não a cidade", () => {
  const day = build({ entries: [event("stop", point("stop", "12:00", 60, { meal: true, place: "Restaurante A" }), 1)] });
  expect(places(day.rows)[0]).toMatchObject({ title: "Restaurante A", note: "Ponto 1 · Almoço, fora da jornada" });
});

test("turno que vem de ontem ou segue amanhã não fala em sair nem chegar", () => {
  const list = [event("start", point("start", "00:00")), leg("00:00", "23:59", 90, true), event("end", point("end", "23:59"))];
  const [start, end] = places(build({ entries: list, workday: { ...workday, carried: true, continues: true } }).rows);
  expect([start.note, end.note]).toEqual(["Já estava rodando na virada do dia", "O turno segue no dia seguinte"]);
  expect(trips(build({ entries: list }).rows)[0].onlyLeg).toBe(true);
});

test("jornada aberta termina na última notícia do veículo, e o silêncio aparece na barra", () => {
  const signal = { latitude: -4, longitude: -45, timestamp: at("10:00"), speed: 40, silent: true };
  const day = build({ entries: [event("start", point("start", "08:56")), leg("08:56", "10:00", 40), { kind: "signal", signal }], workday: { start: at("08:56"), end: null, minutes: 184 }, now: at("12:00") });
  expect(places(day.rows)[1]).toMatchObject({ time: "10:00", title: "A 11 km de Bom Lugar", note: "Último sinal, rodando a 40 km/h, há 2h00", silent: true, tone: "silent" });
  expect(day.bar.map((part) => [part.tone, part.minutes])).toEqual([["moving", 64], ["silent", 120]]);
  const live = build({ entries: [event("start", point("start", "08:56")), { kind: "signal", signal: { ...signal, silent: false, speed: 0 } }], workday: { start: at("08:56"), end: null, minutes: 64 }, now: at("10:01") });
  expect(places(live.rows)[1]).toMatchObject({ note: "Última posição, parado, há 1 min", silent: false });
});

test("o que rodou antes e depois da jornada é contado à parte", () => {
  const gps = (clock: string, latitude: number) => ({ latitude, longitude: -45, timestamp: at(clock), speed: 40 });
  // Um grau de latitude são 111 km: 11 antes, 22 dentro e 33 depois.
  const route = [gps("07:00", -4), gps("08:56", -4.1), gps("12:00", -4.3), gps("19:14", -4.3), gps("21:00", -4.6)];
  expect(build({ route }).outsideKm).toBeCloseTo(44.5, 0);
  expect(build({ route, workday: { ...workday, end: null } }).outsideKm).toBeCloseTo(11.1, 0);
  expect(build({ route, workday: null }).outsideKm).toBe(0);
  expect(build().outsideKm).toBe(0);
});

test("cada parada diz até quando o veículo ficou", () => {
  const [start, first, , third] = places(build().rows);
  expect([start.stay, first.stay, third.stay]).toEqual([null, "parado até 09:50", "parado até 18:53"]);
  expect(places(build({ entries: [event("stop", point("stop", "12:00", 107, { meal: true }), 1)] }).rows)[0].stay).toBe("parado até 13:47");
});

test("ainda parado no mesmo lugar na última notícia: a parada continua, não vira deslocamento", () => {
  // SNX2B54 em 23/12: chegou 09:37, trajeto registrado até 11:22 e última posição 11:52, no mesmo ponto.
  const stop = point("stop", "09:37", 105);
  const signal = { latitude: stop.latitude, longitude: stop.longitude, timestamp: at("11:52"), speed: 0, silent: false };
  const open = { start: at("07:50"), end: null, minutes: 250 };
  const day = build({ entries: [event("start", point("start", "07:50")), leg("07:50", "09:37", 40), event("stop", stop, 1), { kind: "signal", signal }], workday: open, now: at("12:00") });
  expect(places(day.rows)).toHaveLength(2);
  expect(places(day.rows)[1]).toMatchObject({ duration: "2h15", stay: "ainda parado às 11:52" });
  expect(day.parked).toEqual({ minutes: 135, count: 1 });
  expect(day.bar).toEqual([{ tone: "moving", minutes: 107 }, { tone: "field", minutes: 135 }]);
  // Longe da parada, ou andando, é outra notícia.
  for (const other of [{ ...signal, latitude: -4.4 }, { ...signal, speed: 30 }]) {
    expect(places(build({ entries: [event("stop", stop, 1), { kind: "signal", signal: other }], workday: open, now: at("12:00") }).rows)).toHaveLength(2);
  }
  // Rastreador mudo: a parada vai até o último sinal, e o silêncio continua avisado.
  const mute = build({ entries: [event("stop", stop, 1), { kind: "signal", signal: { ...signal, silent: true } }], workday: open, now: at("14:00") });
  expect(places(mute.rows).map((row) => [row.duration, row.silent])).toEqual([["2h15", false], [null, true]]);
  expect(mute.bar).toEqual([{ tone: "field", minutes: 135 }, { tone: "silent", minutes: 128 }]);
});

test("dia parado não tem barra, e diz que não houve movimento", () => {
  const day = build({ idle: true, workday: null, entries: [event("other", point("stop", "00:00", 900, { baseName: "Base Bacabal" }))] });
  expect(day.bar).toEqual([]);
  expect(places(day.rows)[0]).toMatchObject({ title: "Base Bacabal", note: "Sem movimentação no dia" });
});

test("dia parado com início e fim no mesmo lugar mostra o lugar uma vez só", () => {
  const day = build({ idle: true, entries: [event("start", point("start", "21:31")), event("end", point("end", "21:31"))] });
  expect(places(day.rows).map((row) => row.note)).toEqual(["Sem movimentação no dia"]);
});

test("sem cidade por perto, o lugar fica com as coordenadas", () => {
  expect(places(build({ names: { ...names, place: () => null } }).rows)[1].title).toBe("-4.30000, -45.00000");
});

const brief = (clock: string, minutes: number, extra: Partial<StopPoint> = {}) => point("stop", clock, minutes, { brief: true, ...extra });

test("parada curta entra no trecho em que aconteceu, sem virar ponto", () => {
  const day = build({ brief: [brief("09:10", 10), brief("10:00", 6, { isFuelStop: true, fuelStationName: "Ipiranga" }), brief("10:20", 5)] });
  const [first, second, third] = trips(day.rows);
  expect(first).toMatchObject({ minutes: 38, briefMinutes: 10 });
  expect(first.brief.map((item) => [item.time, item.title, item.duration])).toEqual([["09:10", "A 11 km de Bom Lugar", "10 min"]]);
  expect(second.brief.map((item) => [item.time, item.title, item.duration])).toEqual([["10:00", "Posto Ipiranga", "6 min"], ["10:20", "A 11 km de Bom Lugar", "5 min"]]);
  expect(third).toMatchObject({ briefMinutes: 0, brief: [] });
  // Os pontos numerados e o total parado continuam os mesmos.
  expect(day.parked).toEqual(build().parked);
  expect(places(day.rows)).toEqual(places(build().rows));
});

test("na barra, a parada curta sai do tempo rodando e a jornada continua fechando", () => {
  const { bar } = build({ brief: [brief("09:10", 10)] });
  expect(bar.slice(0, 4)).toEqual([{ tone: "moving", minutes: 14 }, { tone: "brief", minutes: 10 }, { tone: "moving", minutes: 14 }, { tone: "offPlan", minutes: 16 }]);
  expect(bar.reduce((sum, part) => sum + part.minutes, 0)).toBe(618);
});

test("almoço estimado: a parada continua inteira na linha, mas as 2h saem do total parado", () => {
  const withLunch = entries.map((entry) =>
    entry.kind === "event" && entry.item.number === 2 ? event("stop", { ...entry.item.point, lunchInside: 120 }, 2) : entry
  );
  const day = build({ entries: withLunch });
  expect(day.parked).toEqual({ minutes: 344, count: 3 });
  // Na barra, o almoço divide a parada: campo e jornada fecham com os totais.
  expect(day.bar.slice(3, 6)).toEqual([{ tone: "onPlan", minutes: 138 }, { tone: "meal", minutes: 120 }, { tone: "onPlan", minutes: 138 }]);
  const row = places(day.rows).find((item) => item.stop.lunchInside)!;
  expect(row.note).toBe("Ponto 2 · Na programação, a 350 m da obra, almoço estimado de 2h00");
  expect(row.duration).toBe("6h36");
});

test("ainda parado depois do almoço estimado: o tempo a mais entra uma vez só", () => {
  const live: TimelineEntry[] = [
    event("start", point("start", "07:00")),
    leg("07:00", "08:00", 20),
    event("stop", point("stop", "08:00", 360, { lunchInside: 120 }), 1),
    { kind: "signal", signal: { latitude: -4.3, longitude: -45, timestamp: at("14:30"), speed: 0, silent: false } as Extract<TimelineEntry, { kind: "signal" }>["signal"] }
  ];
  const day = build({ entries: live, workday: { start: at("07:00"), end: null, minutes: 330, lunchMinutes: 120, lunchEstimated: true }, now: at("14:31") });
  expect(day.parked).toEqual({ minutes: 270, count: 1 });
  expect(day.bar.map((part) => [part.tone, part.minutes])).toEqual([["moving", 60], ["field", 120], ["meal", 120], ["field", 150]]);
});
