import { expect, test } from "bun:test";
import type { Coordinate, StopPoint } from "../types";
import { historyTimeline, numberStops, stopPeriod } from "./history-timeline";

const stop = (kind: StopPoint["kind"], timestamp: number, durationMinutes: number, extra: Partial<StopPoint> = {}) =>
  ({ index: 0, kind, latitude: -3 - timestamp / 1000, longitude: -45, timestamp, durationMinutes, label: "", title: kind, ...extra }) as StopPoint;
const gps = (timestamp: number, latitude: number): Coordinate => ({ latitude, longitude: -45.5, timestamp, speed: 0 });
const summary = (items: ReturnType<typeof historyTimeline>) => items.map((item) => `${item.role}:${item.number ?? "-"}:${item.point.timestamp}`);

test("vai do início para o fim, com as paradas numeradas", () => {
  const points = [stop("end", 900, 0), stop("stop", 500, 47), stop("start", 100, 0), stop("stop", 300, 31)];
  expect(summary(historyTimeline(points, []))).toEqual(["start:-:100", "stop:1:300", "stop:2:500", "end:-:900"]);
});

test("carro parado no ponto de partida: ganha o Início e a parada continua sendo o ponto 1", () => {
  const points = [stop("stop", 100, 31), stop("stop", 500, 47), stop("end", 900, 0)];
  expect(summary(historyTimeline(points, []))).toEqual(["start:-:100", "stop:1:100", "stop:2:500", "end:-:900"]);
});

test("o Início sintetizado usa o primeiro ponto de GPS do trajeto, quando há", () => {
  const first = historyTimeline([stop("stop", 300, 31), stop("end", 900, 0)], [gps(120, -3.5), gps(900, -3.9)])[0];
  expect(first.point).toMatchObject({ kind: "start", latitude: -3.5, longitude: -45.5, timestamp: 120, durationMinutes: 0 });
});

test("sem ponto de fim no relatório: o Fim vem do último ponto de GPS", () => {
  const items = historyTimeline([stop("start", 100, 0), stop("stop", 500, 47)], [gps(100, -3.5), gps(950, -3.9)]);
  expect(summary(items)).toEqual(["start:-:100", "stop:1:500", "end:-:950"]);
  expect(items.at(-1)!.point.latitude).toBe(-3.9);
});

test("sem fim e sem GPS: o Fim é o local da última parada, na hora em que ela terminou", () => {
  const items = historyTimeline([stop("start", 0, 0), stop("stop", 600_000, 10)], []);
  expect(items.at(-1)).toMatchObject({ role: "end", point: { kind: "end", timestamp: 1_200_000, latitude: -603, durationMinutes: 0 } });
});

test("salto de GPS e ponto do relatório entram na ordem, sem número", () => {
  const points = [stop("start", 100, 0), stop("jump", 200, 0), stop("stop", 300, 31), stop("stop", 400, 0, { anchor: true }), stop("end", 900, 0)];
  expect(summary(historyTimeline(points, []))).toEqual(["start:-:100", "jump:-:200", "stop:1:300", "other:-:400", "end:-:900"]);
});

test("parada sem duração não entra; sem nenhum evento, lista vazia", () => {
  expect(historyTimeline([stop("stop", 300, 0)], [])).toEqual([]);
  expect(historyTimeline([], [gps(100, -3)])).toEqual([]);
});

const at = (iso: string) => Date.parse(`${iso}:00-03:00`);
const tz = "America/Fortaleza";

test("parada mostra a chegada e a saída", () => {
  expect(stopPeriod(stop("stop", at("2026-12-16T07:22"), 31), tz)).toBe("16/12 · 07:22 às 07:53");
});

test("parada que vira o dia mostra a data da saída e usa a permanência inteira", () => {
  expect(stopPeriod(stop("stop", at("2026-12-16T22:10"), 110, { stayMinutes: 475 }), tz)).toBe("16/12 · 22:10 às 17/12 · 06:05");
});

test("início, fim, ponto do relatório e parada sem duração não têm período", () => {
  expect(stopPeriod(stop("start", at("2026-12-16T07:00"), 0), tz)).toBeNull();
  expect(stopPeriod(stop("end", at("2026-12-16T18:30"), 20), tz)).toBeNull();
  expect(stopPeriod(stop("stop", at("2026-12-16T09:00"), 12, { anchor: true }), tz)).toBeNull();
  expect(stopPeriod(stop("stop", at("2026-12-16T09:00"), 0), tz)).toBeNull();
});

test("com jornada: início e fim são os dela, e o descanso entra sem número", () => {
  const points = [
    stop("stop", 100, 31, { rest: true, latitude: -3.1 }),
    stop("stop", 3_000_000, 40),
    stop("stop", 9_000_000, 600, { rest: true, latitude: -3.9 }),
    stop("end", 8_900_000, 0, { latitude: -3.8 })
  ];
  const items = historyTimeline(points, [], { start: 100 + 31 * 60_000, end: 8_900_000, minutes: 0 });
  expect(summary(items)).toEqual(["rest:-:100", "start:-:1860100", "stop:1:3000000", "end:-:8900000", "rest:-:9000000"]);
  expect(items[1].point.latitude).toBe(-3.1);
  expect(items[3].point.latitude).toBe(-3.8);
});

test("jornada em andamento não tem item de fim", () => {
  const points = [stop("stop", 100, 31, { rest: true }), stop("stop", 3_000_000, 40)];
  const items = historyTimeline(points, [], { start: 100 + 31 * 60_000, end: null, minutes: 0 });
  expect(items.map((item) => item.role)).toEqual(["rest", "start", "stop"]);
});

test("numeração única: só as paradas da jornada ganham número, na ordem do dia", () => {
  const points = [
    stop("end", 900, 0),
    stop("stop", 500, 47),
    stop("stop", 100, 727, { rest: true }),
    stop("start", 120, 0),
    stop("jump", 400, 0),
    stop("stop", 300, 31),
    stop("stop", 450, 12, { anchor: true }),
    stop("stop", 600, 0)
  ];
  expect(numberStops(points).map((point) => point.pointLabel ?? "-")).toEqual(["-", "2", "-", "-", "-", "1", "-", "-"]);
});

test("os números são os mesmos que o histórico mostra", () => {
  const points = [stop("stop", 100, 31, { rest: true }), stop("stop", 3_000_000, 40), stop("stop", 6_000_000, 20)];
  const numbered = numberStops(points);
  const items = historyTimeline(numbered, [], { start: 100 + 31 * 60_000, end: null, minutes: 0 }).filter((item) => item.role === "stop");
  expect(items.map((item) => String(item.number))).toEqual(items.map((item) => item.point.pointLabel!));
});
