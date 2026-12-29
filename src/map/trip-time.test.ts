import { expect, test } from "bun:test";
import { durationText, tripTime } from "./trip-time";

const km = (value: number) => tripTime([value * 1000])!;

test("o tempo típico sai das viagens medidas, com a faixa em volta", () => {
  expect(km(23.9)).toEqual({ typical: 41, low: 34, high: 50 });
  // Entre duas medidas, fica entre elas.
  expect(km(21.8).typical).toBeGreaterThan(29);
  expect(km(21.8).typical).toBeLessThan(41);
});

test("quanto mais longe, mais tempo, também fora do que foi medido", () => {
  const list = [0.2, 0.7, 2, 5, 10, 25, 50, 90, 130, 300].map((value) => km(value).typical);
  expect([...list].sort((a, b) => a - b)).toEqual(list);
  expect(km(244).typical).toBeCloseTo(334, 0);
});

test("vários trechos somam; sem trecho não há tempo", () => {
  expect(tripTime([23_900, 23_900])).toEqual({ typical: 82, low: 68, high: 100 });
  expect(tripTime([])).toBeNull();
});

test("estimativa longa é arredondada: minuto exato prometeria demais", () => {
  expect([0.4, 3, 18, 38, 58, 82].map(durationText)).toEqual(["1 min", "3 min", "18 min", "40 min", "1h00", "1h20"]);
});
