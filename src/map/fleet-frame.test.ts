import { expect, test } from "bun:test";
import { fleetFrame } from "./fleet-frame";

const fleet = Array.from({ length: 100 }, (_, i): [number, number] => [-46 + (i % 10) * 0.3, -6 + Math.floor(i / 10) * 0.3]);

test("poucos veículos muito longe não mandam no enquadramento", () => {
  const frame = fleetFrame([...fleet, [-34.9, -8.05], [-41.5, -12.4]])!;
  expect(frame[0]).toEqual([-46, -6]);
  expect(frame[1][0]).toBeCloseTo(-43.3);
  expect(frame[1][1]).toBeCloseTo(-3.3);
});

test("quem está só na borda da operação continua no quadro", () => {
  const frame = fleetFrame([...fleet, [-43, -5]])!;
  expect(frame[1][0]).toBe(-43);
});

test("com poucos veículos, como num filtro, todos aparecem", () => {
  expect(fleetFrame([[-46, -6], [-45.9, -6], [-34.9, -8]])).toEqual([[-46, -8], [-34.9, -6]]);
  expect(fleetFrame([])).toBeNull();
});
