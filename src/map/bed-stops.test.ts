import { expect, test } from "bun:test";
import type { StopPoint } from "../types";
import { annotateStopsWithBeds, bedsOf, markBeds, type Parked } from "./bed-stops";

const at = (day: number, time: string) => Date.parse(`2026-12-${String(day).padStart(2, "0")}T${time}:00-03:00`);
const CASA = { latitude: -4.228, longitude: -44.79 };
const OBRA = { latitude: -4.6, longitude: -44.9 };
const BASE = { latitude: -4.22169, longitude: -44.77613 };
const parked = (place: typeof CASA, from: number, to: number): Parked => ({ ...place, from, to });
const night = (place: typeof CASA, day: number) => parked(place, at(day, "19:00"), at(day + 1, "06:00"));
const stop = (place: typeof CASA, over: Partial<StopPoint> = {}): StopPoint => ({ index: 1, kind: "stop", ...place, timestamp: at(20, "14:00"), durationMinutes: 40, label: "", title: "Parada", ...over });

test("é onde o carro dorme quando passou mais de uma noite ali", () => {
  expect(bedsOf([night(CASA, 10), night(CASA, 11)])).toEqual([{ ...CASA, nights: 2, label: "Bacabal" }]);
  expect(bedsOf([night(CASA, 10), night(OBRA, 11)])).toEqual([]);
});

test("a noite que vira o dia conta uma vez só, mesmo cortada em duas", () => {
  expect(bedsOf([parked(CASA, at(10, "19:00"), at(11, "00:00")), parked(CASA, at(11, "00:00"), at(11, "06:00"))])).toEqual([]);
});

test("menos de 3 horas entre 20h e 5h não é noite; carro parado vários dias conta cada uma", () => {
  expect(bedsOf([parked(CASA, at(10, "17:00"), at(10, "22:30")), parked(CASA, at(11, "17:00"), at(11, "22:30"))])).toEqual([]);
  expect(bedsOf([parked(CASA, at(10, "17:00"), at(13, "08:00"))])[0]).toMatchObject({ nights: 3 });
});

test("a base não entra: tempo nela já é contado à parte", () => {
  expect(bedsOf([night(BASE, 10), night(BASE, 11)])).toEqual([]);
});

test("a parada a até 150 m de onde dorme leva o nome do lugar", () => {
  const beds = bedsOf([night(CASA, 10), night(CASA, 11)]);
  const near = { latitude: CASA.latitude + 0.001, longitude: CASA.longitude };
  const far = { latitude: CASA.latitude + 0.002, longitude: CASA.longitude };
  expect(markBeds([stop(near), stop(far)], beds).map((item) => item.bed)).toEqual(["Bacabal", undefined]);
});

test("em Análises ela conta como parada onde dorme, e o cartão de combustível vale mais", () => {
  const annotate = (over: Partial<StopPoint>) => annotateStopsWithBeds([stop(CASA, { bed: "Bacabal", ...over })])[0];
  expect(annotate({})).toMatchObject({ isHotelStop: true, hotelName: "Bacabal" });
  expect(annotate({ isFuelStop: true, fuelStationName: "Posto", durationMinutes: 120 })).toMatchObject({ isHotelStop: true, isFuelStop: false, fuelStationName: null });
  expect(annotate({ isFuelStop: true, durationMinutes: 20 }).isHotelStop).toBeFalsy();
  expect(annotate({ fuelRefillId: "1", isFuelStop: true, durationMinutes: 120 }).isHotelStop).toBeFalsy();
  expect(annotate({ bed: undefined }).isHotelStop).toBeFalsy();
  expect(annotate({ anchor: true }).isHotelStop).toBeFalsy();
});

test("o hotel da equipe dá nome ao lugar onde o carro dorme", () => {
  expect(bedsOf([night(CASA, 10), night(CASA, 11)], [{ id: "x", name: "Hotel A", brand: null, team: true, ...CASA }])[0].label).toBe("Hotel A");
});
