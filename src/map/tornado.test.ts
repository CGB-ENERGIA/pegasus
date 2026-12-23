import { expect, test } from "bun:test";
import { armPath, iconScale, streaksAt, TORNADO_PX } from "./tornado";

test("o desenho tem o tamanho do círculo da obra em qualquer zoom", () => {
  // 3 km de raio a -4°: no zoom 12 são 2 × 3000 m ÷ 19,06 m por pixel.
  const metersPerPixel = (40_075_016.686 * Math.cos((-4 * Math.PI) / 180)) / (512 * 2 ** 12);
  expect(iconScale(3000, -4) * 2 ** 12 * TORNADO_PX).toBeCloseTo(6000 / metersPerPixel, 3);
  expect(iconScale(6000, -4)).toBeCloseTo(iconScale(3000, -4) * 2, 12);
});

test("cada braço vai do contorno até perto do centro, sempre girando para o mesmo lado", () => {
  const arm = armPath(0, 5, 0);
  expect(arm[0].r).toBeCloseTo(1, 5);
  expect(arm[arm.length - 1].r).toBeLessThan(0.2);
  expect(arm[arm.length - 1].r).toBeGreaterThan(0.05); // o olho fica livre para o número da obra
  arm.slice(1).forEach((point, index) => {
    expect(point.r).toBeLessThan(arm[index].r);
    expect(point.angle).toBeGreaterThan(arm[index].angle);
  });
});

test("os braços se repartem igualmente em volta e uma volta completa volta ao começo", () => {
  expect(armPath(1, 5, 0)[0].angle - armPath(0, 5, 0)[0].angle).toBeCloseTo((2 * Math.PI) / 5, 6);
  expect(armPath(0, 5, 1)[3].angle - armPath(0, 5, 0)[3].angle).toBeCloseTo(2 * Math.PI, 6);
});

test("os fios de vento entram pelo contorno, somem no centro e giram mais rápido perto dele", () => {
  for (const time of [0, 0.7, 3.3, 12.9]) {
    for (const streak of streaksAt(time)) {
      expect(streak.r).toBeGreaterThan(0.05);
      expect(streak.r).toBeLessThanOrEqual(1);
      expect(streak.alpha).toBeGreaterThanOrEqual(0);
      expect(streak.alpha).toBeLessThanOrEqual(1);
    }
  }
  const turn = (index: number, from: number) => streaksAt(from + 0.02)[index].angle - streaksAt(from)[index].angle;
  const now = streaksAt(1);
  const inner = now.findIndex((item) => item.r < 0.35 && item.alpha > 0.1);
  const outer = now.findIndex((item) => item.r > 0.8 && item.alpha > 0.1);
  expect(inner).toBeGreaterThanOrEqual(0);
  expect(outer).toBeGreaterThanOrEqual(0);
  expect(turn(inner, 1)).toBeGreaterThan(turn(outer, 1));
  expect(turn(outer, 1)).toBeGreaterThan(0);
});
