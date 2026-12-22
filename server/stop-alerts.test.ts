import { expect, test } from "bun:test";
import type { StopPoint, Vehicle } from "../src/types";
import { alertsWithPlan, historyStopAlerts, liveStopAlertable } from "./stop-alerts";

const at = (hhmm: string, day = "2026-12-16") => Date.parse(`${day}T${hhmm}:00-03:00`);
const CASA: [number, number] = [-3.6816, -45.3965];
const OBRA: [number, number] = [-3.7313, -45.2667];
const stop = (place: [number, number], from: string, to: string): StopPoint => ({
  index: 0, kind: "stop", latitude: place[0], longitude: place[1], timestamp: at(from),
  durationMinutes: Math.round((at(to) - at(from)) / 60_000), label: "", title: "Parada"
});
const vehicle = (stops: StopPoint[], movingMinutes = 120): Vehicle => ({
  id: "v1", imei: "1", name: "Carro", plate: "ABC1D23", driver: "", status: "stopped", speed: 0,
  latitude: 0, longitude: 0, heading: 0, lastUpdate: at("23:59"), stoppedMinutes: 0, movingMinutes,
  distanceTodayKm: movingMinutes ? 80 : 0, repeatedSegments: 0, route: [], stops
});
const now = at("12:00", "2026-12-20");
const day = [
  stop(CASA, "00:00", "07:00"),
  stop(OBRA, "08:00", "11:30"),
  stop([-3.70, -45.30], "12:00", "13:10"),
  stop(OBRA, "14:30", "15:15"),
  stop(OBRA, "16:00", "16:20"),
  stop(CASA, "18:30", "23:59")
];

test("só alerta parada de 30 min ou mais dentro da jornada: nem pernoite, nem almoço, nem parada curta", () => {
  const alerts = historyStopAlerts([vehicle(day)], "2026-12-16", now);
  expect(alerts.map((alert) => [alert.detail, alert.severity, alert.occurredAt])).toEqual([
    ["45 min parado · ABC1D23", "warning", at("15:15")],
    ["3.5 h parado · ABC1D23", "critical", at("11:30")]
  ]);
  expect(alerts[1].title).toBe("Parada prolongada");
  expect(alerts[1].vehicleId).toBe("v1");
});

test("veículo que não saiu no dia não gera alerta de parada", () => {
  expect(historyStopAlerts([vehicle([stop(CASA, "00:00", "23:59")], 0)], "2026-12-16", now)).toEqual([]);
});

test("ao vivo: parada iniciada no expediente alerta", () => {
  expect(liveStopAlertable(at("10:00"), 45)).toBe(true);
  expect(liveStopAlertable(at("16:40"), 60)).toBe(true);
});

test("ao vivo: de noite e de madrugada não alerta", () => {
  expect(liveStopAlertable(at("21:00"), 120)).toBe(false);
  expect(liveStopAlertable(at("03:00"), 400)).toBe(false);
});

test("ao vivo: carro que ainda não saiu de onde dormiu não alerta", () => {
  expect(liveStopAlertable(at("09:00"), 14 * 60)).toBe(false);
});

test("ao vivo: parada de almoço não alerta, mas alerta se passar de 2h30", () => {
  expect(liveStopAlertable(at("13:10"), 70)).toBe(false);
  expect(liveStopAlertable(at("15:10"), 180)).toBe(true);
});

test("ao vivo: menos de 30 min não alerta", () => {
  expect(liveStopAlertable(at("10:00"), 20)).toBe(false);
});

const work = (latitude: number, longitude: number) => ({
  id: 1, order: 1, time: null, status: "programada", kind: null, category: null, pep: null, note: null,
  city: null, latitude, longitude, points: []
});

test("parada na obra programada não alerta; a de fora alerta com o nome certo", () => {
  const stops = [
    stop(CASA, "00:00", "07:00"),
    stop(OBRA, "08:00", "10:00"),
    stop([-3.95, -45.05], "15:00", "15:45"),
    stop(CASA, "18:30", "23:59")
  ];
  const alerts = historyStopAlerts([vehicle(stops)], "2026-12-16", now, () => [work(OBRA[0], OBRA[1])]);
  expect(alerts.map((alert) => [alert.title, alert.detail])).toEqual([["Parada fora da programação", "45 min parado · ABC1D23"]]);
});

test("equipe sem programação continua com o alerta comum", () => {
  const stops = [stop(CASA, "00:00", "07:00"), stop(OBRA, "08:00", "10:00"), stop(CASA, "18:30", "23:59")];
  const alerts = historyStopAlerts([vehicle(stops)], "2026-12-16", now, () => null);
  expect(alerts.map((alert) => alert.title)).toEqual(["Parada prolongada"]);
});

test("parada no lugar onde a equipe descansa é ponto de apoio e não alerta", () => {
  const stops = [
    stop(CASA, "00:00", "07:00"),
    stop(OBRA, "08:00", "10:00"),
    stop(OBRA, "15:00", "15:45"),
    stop(CASA, "16:00", "17:00"),
    stop(CASA, "18:30", "23:59")
  ];
  const alerts = historyStopAlerts([vehicle(stops)], "2026-12-16", now);
  expect(alerts.map((alert) => alert.detail)).toEqual(["45 min parado · ABC1D23", "2.0 h parado · ABC1D23"]);
});

test("nenhuma parada do dia some: a mais longa aparece mesmo com mais de cem depois dela", () => {
  const long = { ...vehicle([stop(CASA, "00:00", "07:00"), stop(OBRA, "08:00", "13:00"), stop(CASA, "18:00", "23:59")]), id: "longa" };
  const others = Array.from({ length: 150 }, (_, index) => ({ ...vehicle([stop(CASA, "00:00", "07:00"), stop(OBRA, "15:00", "16:00"), stop(CASA, "18:00", "23:59")]), id: `v${index}` }));
  const alerts = alertsWithPlan({ source: "import", vehicles: [long, ...others], alerts: [], generatedAt: now } as never, "2026-12-16", now, () => null);
  expect(alerts.length).toBeGreaterThan(150);
  expect(alerts.some((alert) => alert.vehicleId === "longa" && alert.severity === "critical")).toBe(true);
});
