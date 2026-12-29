import { describe, expect, test } from "bun:test";
import type { Coordinate, StopPoint } from "../types";
import type { TimelineItem } from "./history-timeline";
import { lastSignal, markLastSignal, splitSilence, timelineEntries, untilSignal } from "./last-signal";

const MIN = 60_000;
const at = (minute: number, latitude: number, extra: Partial<Coordinate> = {}): Coordinate => ({
  latitude, longitude: -46, timestamp: minute * MIN, speed: 40, ...extra
});
const point = (kind: StopPoint["kind"], minute: number, durationMinutes = 0, extra: Partial<StopPoint> = {}) =>
  ({ index: 0, kind, latitude: -3, longitude: -46, timestamp: minute * MIN, durationMinutes, label: "", title: kind, ...extra }) as StopPoint;
const item = (role: TimelineItem["role"], value: StopPoint, number: number | null = null): TimelineItem => ({ point: value, role, number });

const open = { start: 0, end: null, minutes: 164 };
const vehicle = { status: "offline" as const, latitude: -3.4, longitude: -46.3, lastUpdate: 71 * MIN, speed: 40 };

describe("último sinal", () => {
  test("com a jornada em andamento, é onde e quando o veículo foi visto pela última vez", () => {
    expect(lastSignal({ vehicle, route: [at(0, -3.5), at(70, -3.41)], workday: open })).toEqual({
      latitude: -3.4, longitude: -46.3, timestamp: 71 * MIN, speed: 40, silent: true
    });
  });

  test("se o trajeto tem um ponto mais novo que o cadastro, vale o trajeto", () => {
    const signal = lastSignal({ vehicle, route: [at(0, -3.5), at(80, -3.3, { speed: 0 })], workday: open });
    expect(signal).toMatchObject({ latitude: -3.3, timestamp: 80 * MIN, speed: 0 });
  });

  test("jornada encerrada, ou sem jornada, não tem último sinal: o fim já diz tudo", () => {
    expect(lastSignal({ vehicle, route: [], workday: { ...open, end: 90 * MIN } })).toBeNull();
    expect(lastSignal({ vehicle, route: [], workday: null })).toBeNull();
  });

  test("no mapa, o ponto final só é o último sinal enquanto a jornada não terminou", () => {
    const stops = [point("start", 0), point("end", 71)];
    expect(markLastSignal(stops, open).map((stop) => Boolean(stop.lastSignal))).toEqual([false, true]);
    expect(markLastSignal(stops, { ...open, end: 71 * MIN })).toEqual(stops);
  });
});

test("o tempo mudo sai do deslocamento, sem passar do que sobrou da jornada", () => {
  const signal = { latitude: -3, longitude: -46, timestamp: 71 * MIN, speed: 40, silent: true };
  expect(splitSilence(164, signal, 169 * MIN)).toEqual({ moving: 66, silent: 98 });
  expect(splitSilence(40, signal, 169 * MIN)).toEqual({ moving: 0, silent: 40 });
  expect(splitSilence(164, { ...signal, silent: false }, 169 * MIN)).toEqual({ moving: 164, silent: 0 });
  expect(splitSilence(164, null, 169 * MIN)).toEqual({ moving: 164, silent: 0 });
});

describe("linhas do histórico", () => {
  const kinds = (entries: ReturnType<typeof timelineEntries>) => entries.map((entry) => entry.kind);

  test("sem nenhuma parada: início, o trajeto e o último sinal", () => {
    const route = Array.from({ length: 72 }, (_, i) => at(i, -3.5 + (i / 71) * 0.2));
    const signal = lastSignal({ vehicle, route, workday: open })!;
    const entries = timelineEntries([item("start", point("start", 0))], route, signal);
    expect(kinds(entries)).toEqual(["event", "leg", "signal"]);
    expect(entries[1]).toMatchObject({ from: 0, to: 71 * MIN, onlyLeg: true });
    expect((entries[1] as { km: number }).km).toBeCloseTo(22.2, 0);
  });

  test("um trajeto entre cada par de eventos, contado da saída da parada até a chegada na próxima", () => {
    const route = [at(0, -3.5), at(20, -3.47), at(50, -3.47, { speed: 0 }), at(80, -3.44)];
    const items = [item("start", point("start", 0)), item("stop", point("stop", 20, 30), 1), item("end", point("end", 80))];
    const entries = timelineEntries(items, route, null);
    expect(kinds(entries)).toEqual(["event", "leg", "event", "leg", "event"]);
    expect(entries[3]).toMatchObject({ from: 50 * MIN, to: 80 * MIN, onlyLeg: false });
  });

  test("salto impossível fica fora da conta; falha de sinal na estrada entra, como na distância do dia", () => {
    const route = [at(0, -3.5), at(10, -3.48), at(11, -4.4), at(12, -3.48), at(19, -3.4), at(30, -3.38)];
    const items = [item("start", point("start", 0)), item("end", point("end", 30))];
    expect((timelineEntries(items, route, null)[1] as { km: number }).km).toBeCloseTo(13.3, 1);
  });

  test("não inventa trajeto no descanso, em salto de GPS nem em manobra curta", () => {
    const rest = [item("rest", point("stop", 0, 60, { rest: true })), item("start", point("start", 60))];
    expect(kinds(timelineEntries(rest, [at(0, -3.5), at(60, -3.4)], null))).toEqual(["event", "event"]);
    const jump = [item("start", point("start", 0)), item("end", point("end", 30))];
    expect(kinds(timelineEntries(jump, [at(0, -3.5), at(30, -3.47, { gapBefore: true })], null))).toEqual(["event", "event"]);
    expect(kinds(timelineEntries(jump, [at(0, -3.5), at(30, -3.501)], null))).toEqual(["event", "event"]);
  });

  test("parado e com sinal, a própria parada já é a última notícia; se ficou mudo, o aviso aparece", () => {
    const items = [item("start", point("start", 0)), item("stop", point("stop", 40, 31), 1)];
    const signal = { latitude: -3, longitude: -46, timestamp: 71 * MIN, speed: 0, silent: false };
    expect(kinds(timelineEntries(items, [], signal))).toEqual(["event", "event"]);
    expect(kinds(timelineEntries(items, [], { ...signal, silent: true }))).toEqual(["event", "event", "signal"]);
  });
});

describe("a última parada vai até o último sinal", () => {
  const signal = { latitude: -3, longitude: -46, timestamp: 91 * MIN, speed: 0, silent: true };
  const stops = [point("start", 0), point("stop", 10, 21), point("end", 31)];
  const minutes = (given: StopPoint[], last: typeof signal | null, route: Coordinate[] = []) => untilSignal(given, last, route).find((stop) => stop.kind === "stop")!.durationMinutes;

  test("o carro não saiu do lugar", () => {
    expect(minutes(stops, signal)).toBe(81);
    expect(minutes(stops, signal, [at(20, -3, { speed: 0 }), at(40, -3.001, { speed: 0 })])).toBe(81);
  });
  test("saiu, está longe, está andando, é descanso ou não há jornada aberta: fica como está", () => {
    expect(minutes(stops, signal, [at(40, -3.2)])).toBe(21);
    expect(minutes(stops, { ...signal, latitude: -3.1 })).toBe(21);
    expect(minutes(stops, { ...signal, speed: 40 })).toBe(21);
    expect(minutes([point("stop", 10, 21, { rest: true })], signal)).toBe(21);
    expect(untilSignal(stops, null, [])).toBe(stops);
  });
});
