import { expect, test } from "bun:test";
import { houseShape } from "./house-shape";

test("casa retangular ganha telhado de duas águas, com a cumeeira no lado maior", () => {
  const shape = houseShape([[0, 0], [12, 0], [12, 8], [0, 8]]);
  expect(shape.gable).toBe(true);
  expect(shape.length).toBeCloseTo(12);
  expect(shape.width).toBeCloseTo(8);
  expect([Math.round(shape.x), Math.round(shape.y)]).toEqual([6, 4]);
  expect(Math.abs(Math.sin(shape.angle))).toBeCloseTo(0, 5);
  expect(shape.wall).toBeGreaterThan(2.4);
  expect(shape.wall).toBeLessThan(3.6);
});

test("casa girada mantém as medidas", () => {
  const turn = ([x, y]: [number, number]): [number, number] => [x * Math.cos(0.6) - y * Math.sin(0.6), x * Math.sin(0.6) + y * Math.cos(0.6)];
  const shape = houseShape(([[0, 0], [12, 0], [12, 8], [0, 8]] as Array<[number, number]>).map(turn));
  expect(shape.length).toBeCloseTo(12, 3);
  expect(shape.width).toBeCloseTo(8, 3);
});

test("contorno em L fica com laje, no próprio contorno; galpão é mais alto; altura informada vale", () => {
  expect(houseShape([[0, 0], [20, 0], [20, 6], [6, 6], [6, 20], [0, 20]]).gable).toBe(false);
  expect(houseShape([[0, 0], [60, 0], [60, 30], [0, 30]]).wall).toBeGreaterThan(4.5);
  expect(houseShape([[0, 0], [12, 0], [12, 8], [0, 8]], 9).wall).toBe(9);
});
