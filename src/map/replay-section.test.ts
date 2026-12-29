import { expect, test } from "bun:test";
import type { Coordinate, StopPoint } from "../types";
import { progressAtTimestamp, readableRoute } from "./playback";
import { sectionOf } from "./replay-section";

const DAY = "2026-12-22";
const at = (clock: string) => Date.parse(`${DAY}T${clock}:00-03:00`);
const point = (clock: string, latitude: number, extra: Partial<Coordinate> = {}) => ({ timestamp: at(clock), latitude, longitude: -44, speed: 40, ...extra }) as Coordinate;
const stop = (clock: string, minutes: number, latitude: number, extra: Partial<StopPoint> = {}) => ({ timestamp: at(clock), durationMinutes: minutes, latitude, longitude: -44, kind: "stop", index: 0, ...extra }) as StopPoint;

// Base (-4), obra (-4.2) e o posto (-4.4); 0,2 grau são 22,2 km.
const route = [
  point("08:00", -4), point("08:15", -4.1), point("08:30", -4.2), point("11:40", -4.2),
  point("11:52", -4.3), point("12:05", -4.4), point("13:12", -4.4), point("13:25", -4.3), point("13:40", -4.2),
  point("16:00", -4.2), point("16:20", -4.1), point("16:40", -4)
];
const stops = [
  stop("06:00", 120, -4, { baseName: "Base Bacabal", rest: true }), stop("08:30", 190, -4.2), stop("12:05", 67, -4.4, { isFuelStop: true, fuelStationName: "Posto Joyce" }),
  stop("13:40", 140, -4.2), stop("16:40", 300, -4, { baseName: "Base Bacabal", rest: true })
];
const trace = { day: DAY, route, stops };
const place = () => "Alto Alegre";
const cut = (from: string, to: string, given = trace) => {
  const shown = readableRoute(given.route);
  return sectionOf(given, progressAtTimestamp(shown, at(from)), progressAtTimestamp(shown, at(to)), place)!;
};
const legs = (section: ReturnType<typeof cut>) => section.trip && {
  go: [section.trip.go.from, section.trip.go.to, section.trip.go.minutes],
  stay: [section.trip.stay.place, section.trip.stay.minutes],
  back: section.trip.back && [section.trip.back.from, section.trip.back.to, section.trip.back.minutes]
};
const near = (value: number, target: number, slack: number) => expect(Math.abs(value - target)).toBeLessThanOrEqual(slack);

test("trecho com a ida e a volta dentro: tempo na estrada separado do tempo no local", () => {
  const section = cut("11:40", "13:40");
  const trip = section.trip!;
  expect(trip.go).toMatchObject({ from: "11:40", to: "12:05", minutes: 25 });
  expect(trip.stay).toEqual({ place: "Posto Joyce", minutes: 67 });
  expect(trip.back!.from).toBe("13:12");
  near(trip.back!.minutes, 28, 3);
  near(trip.go.km, 22.2, 0.3);
  expect(section).toMatchObject({ from: "11:40", to: "13:40", minutes: 120, stoppedMinutes: 67 });
  near(section.km, 44.5, 0.3);
});

test("marcado só até o local: a volta é a que veio depois, no mesmo dia", () => {
  const trip = cut("11:40", "12:05").trip!;
  expect(trip.go).toMatchObject({ from: "11:40", to: "12:05", minutes: 25 });
  expect(trip.stay).toEqual({ place: "Posto Joyce", minutes: 67 });
  near(trip.back!.minutes, 28, 3);
});

test("fim marcado numa segunda passagem pelo local: a ida termina na primeira chegada", () => {
  const trip = cut("08:00", "13:45").trip!;
  expect(trip.go).toMatchObject({ from: "08:00", to: "08:30", minutes: 30, stoppedMinutes: 0 });
  expect(trip.stay).toEqual({ place: "Alto Alegre", minutes: 450 });
});

test("o nome do local é o de onde ele ficou mais tempo somado, não o da maior parada", () => {
  const split = { ...trace, stops: [stops[0], stop("08:30", 50, -4.2), stop("10:00", 50, -4.2), stops[2], stop("13:40", 40, -4.2), stops[4]] };
  expect(cut("08:00", "16:40", split).trip!.stay.place).toBe("Alto Alegre");
});

test("começo marcado com o carro parado: a ida conta de quando ele saiu", () => {
  expect(cut("10:00", "13:40").trip!.go).toMatchObject({ from: "11:40", minutes: 25 });
});

test("o dia todo: da base ao trabalho e de volta", () => {
  const trip = cut("08:00", "16:40").trip!;
  expect(trip.go).toMatchObject({ from: "08:00", to: "08:30", minutes: 30 });
  // Da chegada ao primeiro ponto até a saída do último, com o que houve no meio.
  expect(trip.stay).toEqual({ place: "Alto Alegre", minutes: 450 });
  near(trip.back!.minutes, 38, 3);
});

test("não voltou naquele dia, ou nem saiu do lugar", () => {
  const oneWay = { day: DAY, route: route.slice(0, 7), stops: stops.slice(0, 3) };
  expect(legs(cut("08:00", "12:05", oneWay))).toEqual({ go: ["08:00", "12:05", 245], stay: ["Posto Joyce", 67], back: null });
  expect(cut("08:35", "11:00").trip).toBeNull();
});

test("a ordem das marcas não importa, e marca repetida não é trecho", () => {
  expect(cut("13:40", "11:40")).toEqual(cut("11:40", "13:40"));
  expect(cut("12:00", "12:00")).toBeNull();
});
