import { expect, test } from "bun:test";
import { markGaps } from "./load-ride";

const at = (longitude: number, minute: number, extra = {}) => ({ longitude, latitude: -4, timestamp: minute * 60_000, speed: 0, ...extra });

test("salto impossível e buraco já marcado não ganham caminho; trecho normal, sim", () => {
  const places = markGaps([at(-44, 0), at(-44.005, 1), at(-45, 2), at(-45.005, 3), at(-45.01, 4, { gapBefore: true })]);
  expect(places.map((place) => Boolean(place.gapBefore))).toEqual([false, false, true, false, true]);
});

test("sinal sem posição fica de fora", () => {
  expect(markGaps([at(-44, 0), { ...at(0, 1), latitude: 0 }, at(-44.001, 2)])).toHaveLength(2);
});
