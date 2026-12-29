import { expect, test } from "bun:test";
import type { StopPoint } from "../types";
import { insightOfDay } from "./day-insights";
import { isWork } from "./day-trace";
import { pointCard } from "./map-point";

const at = Date.parse("2026-12-29T09:06:00-03:00");
const stop: StopPoint = {
  index: 1, kind: "stop", latitude: -5.31, longitude: -44.48, timestamp: at, durationMinutes: 60, label: "", title: "", baseName: null, pointLabel: "1",
  workshop: { os: "26120183", kind: "corretiva", reason: "Revisão", from: at, to: null, forecast: null, place: "Base pdt", status: null, base: "Base Presidente Dutra" }
};

test("o ponto no mapa diz oficina, o motivo, a base e a OS", () => {
  const card = pointCard(stop, [], { timeZone: "America/Fortaleza", place: () => null });
  expect(card.title).toBe("Ponto 1 · Oficina");
  expect(card.lines).toContain("Corretiva · Revisão");
  expect(card.lines).toContain("Base Presidente Dutra · OS 26120183");
});

test("tempo de oficina é separado do tempo em campo, e não é serviço", () => {
  const day = insightOfDay({ day: "2026-12-29", stops: [stop, { ...stop, workshop: undefined, timestamp: at + 7_200_000, durationMinutes: 30 }], workday: null, distanceKm: 0 });
  expect([day.workshopMinutes, day.fieldMinutes]).toEqual([60, 30]);
  expect(isWork(stop)).toBe(false);
});
