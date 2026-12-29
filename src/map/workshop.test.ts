import { describe, expect, test } from "bun:test";
import type { StopPoint, WorkshopOrder } from "../types";
import { activeOrder, annotateStopsWithWorkshop, orderKeepingFromWork, ordersForDay, ordersOfDay, workshopMinutes, workshopNotice } from "./workshop";

const DAY = "2026-12-29";
const at = (clock: string, day = DAY) => Date.parse(`${day}T${clock}:00-03:00`);
const order = (from: string, to: string | null, over: Partial<WorkshopOrder> = {}): WorkshopOrder => ({
  os: "26120183", kind: "corretiva", reason: "Revisão", from: at(from), to: to ? at(to) : null, forecast: at("11:05"), place: "Base pdt", status: "Em Execução", ...over
});
const stop = (from: string, minutes: number, over: Partial<StopPoint> = {}): StopPoint => ({
  index: 1, kind: "stop", latitude: -5.31, longitude: -44.48, timestamp: at(from), durationMinutes: minutes, label: "", title: "", ...over
});
const NOW = at("12:00");

describe("paradas na oficina", () => {
  test("a parada na base durante a OS é oficina, e não base", () => {
    const [marked] = annotateStopsWithWorkshop([stop("09:06", 60, { baseName: "Base Presidente Dutra" })], [order("09:04", null)], NOW);
    expect(marked.workshop).toMatchObject({ os: "26120183", base: "Base Presidente Dutra" });
    expect(marked.baseName).toBeNull();
  });
  test("vale também a parada que começou antes de abrirem a OS, se a maior parte foi depois", () => {
    const orders = [order("09:04", null)];
    expect(annotateStopsWithWorkshop([stop("08:40", 60)], orders, NOW)[0].workshop).toBeDefined();
    expect(annotateStopsWithWorkshop([stop("08:00", 70)], orders, NOW)[0].workshop).toBeUndefined();
  });
  test("depois da saída, e antes da entrada, a parada é a de sempre", () => {
    const orders = [order("09:04", "10:00")];
    const stops = [stop("07:00", 60), stop("10:30", 60, { baseName: "Base X" })];
    expect(annotateStopsWithWorkshop(stops, orders, NOW)).toEqual(stops);
  });
  test("tira o 'fora da programação', mas quem está na obra está na obra", () => {
    const orders = [order("09:04", null)];
    const [off, on] = annotateStopsWithWorkshop([stop("09:30", 60, { plan: { inside: false, distanceM: 9000 } }), stop("10:40", 60, { plan: { inside: true, distanceM: 10 } })], orders, NOW);
    expect(off.workshop).toBeDefined();
    expect(off.plan).toBeUndefined();
    expect(on.workshop).toBeUndefined();
  });
  test("descanso e almoço continuam fora da jornada", () => {
    const [rest, meal] = annotateStopsWithWorkshop([stop("20:00", 200, { rest: true }), stop("12:00", 60, { meal: true })], [order("09:04", null)], at("23:59"));
    expect(rest.rest).toBe(true);
    expect(meal.meal).toBe(true);
    expect(rest.workshop).toBeDefined();
  });
  test("ponto de início, salto de GPS e lista sem OS passam intactos", () => {
    const stops = [stop("09:10", 0, { kind: "start" }), stop("09:30", 5, { kind: "jump" })];
    expect(annotateStopsWithWorkshop(stops, [order("09:04", null)], NOW)).toEqual(stops);
    const same = [stop("09:30", 60)];
    expect(annotateStopsWithWorkshop(same, undefined, NOW)).toBe(same);
  });
});

test("OS que tocam o dia, da mais nova à mais antiga, e a aberta num instante", () => {
  const old = order("08:00", "17:00", { from: at("08:00", "2026-12-20"), to: at("17:00", "2026-12-21") });
  const long = order("08:00", null, { os: "L", from: at("08:00", "2026-12-26") });
  const later = order("09:04", "10:00", { os: "B" });
  expect(ordersOfDay([old, long, later], DAY).map((item) => item.os)).toEqual(["B", "L"]);
  expect(activeOrder([later], at("09:30"))?.os).toBe("B");
  expect(activeOrder([later], at("10:30"))).toBeNull();
  expect(activeOrder(undefined, NOW)).toBeNull();
});

describe("aviso do cartão", () => {
  test("aberta hoje, com a previsão", () => {
    expect(workshopNotice([order("09:04", null)], DAY, at("10:00"))).toEqual({ title: "Na oficina desde 09:04", detail: "Corretiva · Revisão · previsão 11:05" });
  });
  test("previsão que já passou é dita", () => {
    expect(workshopNotice([order("09:04", null)], DAY, NOW)?.detail).toBe("Corretiva · Revisão · previsão 11:05, já passou");
  });
  test("aberta em outro dia mostra a data; previsão de outro dia também", () => {
    const long = order("08:46", null, { from: at("08:46", "2026-12-28"), forecast: at("08:47", "2027-01-08"), reason: "PROBLEMA NO MOTOR" });
    expect(workshopNotice([long], DAY, NOW)).toEqual({ title: "Na oficina desde 28/12 às 08:46", detail: "Corretiva · Problema no motor · previsão 08/01 às 08:47" });
  });
  test("encerrada, ou num dia que passou, conta o período", () => {
    expect(workshopNotice([order("09:04", "11:20")], DAY, NOW)).toEqual({ title: "Oficina das 09:04 às 11:20", detail: "Corretiva · Revisão" });
    expect(workshopNotice([order("09:04", null)], DAY, at("12:00", "2026-12-31"))).toEqual({ title: "Oficina a partir das 09:04", detail: "Corretiva · Revisão" });
    expect(workshopNotice([order("08:00", "10:00", { from: at("08:00", "2026-12-28") })], DAY, NOW)?.title).toBe("Oficina até as 10:00");
  });
  test("sem OS no dia não há aviso", () => expect(workshopNotice([], DAY, NOW)).toBeNull());
});

test("OS que explica não ir à obra: tomou boa parte do expediente", () => {
  expect(orderKeepingFromWork([order("09:04", null)], DAY, at("23:00"))?.os).toBe("26120183");
  expect(orderKeepingFromWork([order("08:00", "09:30")], DAY, at("23:00"))).toBeNull();
  // Ao vivo, vale o que já passou do expediente: aberta agora conta.
  expect(orderKeepingFromWork([order("09:04", null)], DAY, at("09:40"))?.os).toBe("26120183");
});

describe("tempo de oficina na jornada", () => {
  const point = (clock: string, speed: number) => ({ latitude: 0, longitude: 0, timestamp: at(clock), speed });
  const shift = { start: at("07:08"), end: null, minutes: 0 };
  const inWorkshop = annotateStopsWithWorkshop([stop("09:06", 21)], [order("09:04", null)], NOW);

  test("conta da entrada até agora, mesmo que o GPS só tenha visto 21 minutos de parada", () => {
    expect(workshopMinutes([order("09:04", null)], shift, inWorkshop, [point("08:00", 60), point("09:04", 20), point("09:27", 0)], at("10:34"))).toBe(90);
  });
  test("o que o carro andou com a OS aberta não é oficina", () => {
    const route = [point("09:30", 40), point("09:38", 40), point("09:46", 0)];
    expect(workshopMinutes([order("09:04", null)], shift, inWorkshop, route, at("10:34"))).toBe(74);
  });
  test("almoço, descanso e parada na obra ficam com o nome deles", () => {
    const stops = [stop("09:20", 30, { meal: true }), stop("10:00", 10, { plan: { inside: true, distanceM: 1 } })];
    expect(workshopMinutes([order("09:04", null)], shift, stops, [], at("10:34"))).toBe(50);
  });
  test("só dentro da jornada; sem OS ou sem jornada, só as paradas marcadas", () => {
    expect(workshopMinutes([order("06:00", "08:08")], { ...shift, end: at("17:00") }, [], [], at("20:00"))).toBe(60);
    expect(workshopMinutes(undefined, shift, [], [], NOW)).toBe(0);
    expect(workshopMinutes([order("09:04", null)], null, inWorkshop, [], NOW)).toBe(21);
  });
});

describe("OS que ficou aberta com o carro já rodando", () => {
  const old = order("08:07", null, { from: at("08:07", "2026-12-12"), forecast: at("10:44", "2026-12-12"), kind: "preventiva", reason: "REVISAO PREVENTIVA" });
  const driving = (given: WorkshopOrder, km: number) => Boolean(ordersForDay([given], DAY, km)[0].driving);

  test("aberta de outro dia: 20 km é serviço; com a previsão vencida, 5 km bastam", () => {
    const inTime = { ...old, forecast: at("08:00", "2027-01-08") };
    expect([driving(inTime, 19), driving(inTime, 20), driving(old, 4), driving(old, 5), driving({ ...old, forecast: null }, 19)]).toEqual([false, true, false, true, false]);
  });
  test("no dia em que saiu, rodou depois de sair: a OS não ficou esquecida", () => {
    expect(driving({ ...old, to: at("07:40") }, 90)).toBe(false);
    expect(driving({ ...old, to: at("07:40", "2026-12-31") }, 90)).toBe(true);
  });
  test("no dia da entrada o carro chegou rodando: não diz nada", () => expect(driving(order("09:04", null), 200)).toBe(false));
  test("não marca parada, não cala alerta, não explica obra nem conta tempo", () => {
    const orders = ordersForDay([old], DAY, 84);
    const stops = [stop("09:30", 60)];
    expect(annotateStopsWithWorkshop(stops, orders, NOW)).toEqual(stops);
    expect(activeOrder(orders, NOW)).toBeNull();
    expect(orderKeepingFromWork(orders, DAY, NOW)).toBeNull();
    expect(workshopMinutes(orders, { start: at("07:00"), end: null }, stops, [], NOW)).toBe(0);
  });
  test("o cartão diz que a OS continua aberta", () => {
    expect(workshopNotice(ordersForDay([old], DAY, 84), DAY, NOW)).toEqual({ title: "OS aberta desde 12/12 às 08:07", detail: "Preventiva · Revisao preventiva · mas o carro está rodando" });
  });
});
