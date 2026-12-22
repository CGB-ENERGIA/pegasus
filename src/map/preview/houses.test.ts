import { expect, test } from "bun:test";
import { buildHouses, roofColor, type PlacedHouse } from "./houses";

const house = (ring: Array<[number, number]>, ground = 10): PlacedHouse => ({ building: { ring: [] }, ring, ground, photo: null });

test("casa fica em pé no chão dela, com o telhado acima da parede", () => {
  const mesh = buildHouses([house([[0, 0], [12, 0], [12, 8], [0, 8]])])!;
  mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox!;
  expect(min.z).toBeLessThan(10);
  expect(max.z).toBeGreaterThan(13);
  expect(max.z).toBeLessThan(16);
  expect(max.x - min.x).toBeCloseTo(12.8, 1);
});

test("sentido do contorno não muda a casa; cisco de menos de 9 m² não vira casa", () => {
  const ring: Array<[number, number]> = [[0, 0], [12, 0], [12, 8], [0, 8]];
  const count = (points: Array<[number, number]>) => buildHouses([house(points)])!.geometry.getAttribute("position").count;
  expect(count([...ring].reverse())).toBe(count(ring));
  expect(buildHouses([house([[0, 0], [2, 0], [2, 2], [0, 2]])])).toBeNull();
});

test("telhado puxa a cor da foto; verde de árvore ou sombra viram telha", () => {
  expect(roofColor([0.6, 0.35, 0.28], 0).r).toBeGreaterThan(roofColor([0.6, 0.35, 0.28], 0).b);
  expect(roofColor([0.2, 0.4, 0.2], 0).getHexString()).toBe(roofColor(null, 0).getHexString());
  expect(roofColor([0.05, 0.05, 0.05], 0).getHexString()).toBe(roofColor(null, 0).getHexString());
});
