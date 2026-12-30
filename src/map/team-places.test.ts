import { expect, test } from "bun:test";
import type { Hotel, StopPoint } from "../types";
import { nearestHotel } from "./hotels";
import { mergeHotels, nameStops, type TeamPlace } from "./team-places";

const HOTEL = { latitude: -4.5, longitude: -45.1 };
const near = (meters: number, from = HOTEL) => ({ latitude: from.latitude + meters / 111_320, longitude: from.longitude });
const FOOD = near(2_000);
const places: TeamPlace[] = [
  { name: "Hotel da Equipe", kind: "hotel", ...HOTEL },
  { name: "Restaurante da Equipe", kind: "food", ...FOOD }
];
const stop = (place: typeof HOTEL, over: Partial<StopPoint> = {}): StopPoint => ({ index: 1, kind: "stop", ...place, timestamp: 0, durationMinutes: 40, label: "", title: "Parada", ...over });
const nameOf = (place: typeof HOTEL, over: Partial<StopPoint>) => nameStops([stop(place, over)], places)[0].place;

test("o almoço leva o nome do restaurante a até 80 m", () => {
  expect(nameOf(near(70, FOOD), { meal: true })).toBe("Restaurante da Equipe");
  expect(nameOf(near(90, FOOD), { meal: true })).toBeUndefined();
});

test("almoço no hotel da equipe também tem nome", () => {
  expect(nameOf(near(50), { meal: true })).toBe("Hotel da Equipe");
});

test("o descanso leva o nome do hotel a até 120 m, nunca o do restaurante", () => {
  expect(nameOf(near(110), { rest: true })).toBe("Hotel da Equipe");
  expect(nameOf(near(130), { rest: true })).toBeUndefined();
  expect(nameOf(FOOD, { rest: true })).toBeUndefined();
});

test("parada de serviço, base e oficina ao lado não ganham nome de restaurante", () => {
  expect(nameOf(FOOD, {})).toBeUndefined();
  expect(nameOf(HOTEL, { rest: true, baseName: "Base Bacabal" })).toBeUndefined();
  expect(nameOf(HOTEL, { rest: true, workshop: { os: "1", kind: null, reason: null, from: 0, to: null, forecast: null, place: null, status: null, base: null } })).toBeUndefined();
});

test("sem lista, as paradas ficam como estão", () => {
  const stops = [stop(HOTEL, { rest: true })];
  expect(nameStops(stops, [])).toBe(stops);
});

test("o hotel da equipe toma o lugar do mesmo hotel no mapa, e só vale de perto", () => {
  const map: Hotel[] = [
    { id: "a", name: "Mesmo hotel, outro nome", brand: null, ...near(60) },
    { id: "b", name: "Outro hotel", brand: null, ...near(600) }
  ];
  const merged = mergeHotels(map, places);
  expect(merged.map((hotel) => hotel.name)).toEqual(["Hotel da Equipe", "Outro hotel"]);
  // A 400 m do hotel da equipe e a 200 m do outro: o da equipe não alcança.
  expect(nearestHotel(near(400).latitude, near(400).longitude, merged, 700)!.hotel.name).toBe("Outro hotel");
  const alone = near(-300);
  expect(nearestHotel(alone.latitude, alone.longitude, [merged[0]], 700)).toBeNull();
  expect(nearestHotel(HOTEL.latitude, HOTEL.longitude, merged, 700)!.hotel.name).toBe("Hotel da Equipe");
});
