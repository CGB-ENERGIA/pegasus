import { expect, test } from "bun:test";
import { cameraFor, dragView, look, step, type Eye } from "./walk";

const eye: Eye = { longitude: -44, latitude: -4, height: 6, bearing: 0, pitch: 80 };

test("em frente segue o olhar; de lado, perpendicular a ele", () => {
  const north = step(eye, { forward: 1, side: 0, fast: false }, 1000);
  expect(north.latitude).toBeGreaterThan(eye.latitude);
  expect(north.longitude).toBeCloseTo(eye.longitude, 9);
  const east = step({ ...eye, bearing: 90 }, { forward: 1, side: 0, fast: false }, 1000);
  expect(east.longitude).toBeGreaterThan(eye.longitude);
  expect(east.latitude).toBeCloseTo(eye.latitude, 9);
  const right = step(eye, { forward: 0, side: 1, fast: false }, 1000);
  expect(right.longitude).toBeGreaterThan(eye.longitude);
});

test("na diagonal não anda mais rápido; correndo, sim; no alto, também", () => {
  const far = (next: Eye) => Math.hypot(next.latitude - eye.latitude, next.longitude - eye.longitude);
  const straight = far(step(eye, { forward: 1, side: 0, fast: false }, 1000));
  expect(far(step(eye, { forward: 1, side: 1, fast: false }, 1000)) / straight).toBeCloseTo(1, 2);
  expect(far(step(eye, { forward: 1, side: 0, fast: true }, 1000))).toBeGreaterThan(straight * 2);
  expect(far(step({ ...eye, height: 60 }, { forward: 1, side: 0, fast: false }, 1000))).toBeGreaterThan(straight * 2);
});

test("olhar gira sem fim, mas não vira de cabeça para baixo; a altura tem limites", () => {
  expect(look(eye, { turn: -30, tilt: 0 }).bearing).toBe(330);
  expect(look(eye, { turn: 0, tilt: 60 }).pitch).toBeLessThanOrEqual(85);
  expect(look(eye, { turn: 0, tilt: -200 }).pitch).toBeGreaterThanOrEqual(20);
  expect(look(eye, { turn: 0, tilt: 0, lift: 0.0001 }).height).toBeGreaterThanOrEqual(1.7);
  expect(look(eye, { turn: 0, tilt: 0, lift: 9999 }).height).toBeLessThanOrEqual(200);
});

test("a câmera olha para um ponto logo adiante dos olhos, na direção e na altura certas", () => {
  const { center, elevation, zoom } = cameraFor({ longitude: -44, latitude: -4, altitude: 50, bearing: 90, pitch: 80 }, 700);
  expect(center[0]).toBeGreaterThan(-44);
  expect(center[1]).toBeCloseTo(-4, 9);
  const ahead = (center[0] + 44) * 111_195 * Math.cos((4 * Math.PI) / 180);
  expect((50 - elevation) / ahead).toBeCloseTo(1 / Math.tan((80 * Math.PI) / 180), 6);
  // Distância na tela e no chão batem: 60 m à frente ocupam a distância focal da vista.
  const pixelsPerMeter = (512 * 2 ** zoom) / (40_030_174 * Math.cos((center[1] * Math.PI) / 180));
  expect(pixelsPerMeter * Math.hypot(ahead, 50 - elevation)).toBeCloseTo(700 / 2 / Math.tan(((36.87 / 2) * Math.PI) / 180), 0);
});

test("a vista vai para onde o mouse vai: direita gira para a direita, para cima sobe", () => {
  // Andando: olha para o lado do arraste.
  expect(dragView("walk", 100, 0).turn).toBeGreaterThan(0);
  expect(dragView("walk", 0, -100).tilt).toBeGreaterThan(0);
  // Em volta: para cima a câmera sobe, olhando mais de cima (menos inclinada).
  expect(dragView("orbit", 100, 0).turn).toBeGreaterThan(0);
  expect(dragView("orbit", 0, -100).tilt).toBeLessThan(0);
  expect(dragView("orbit", -100, 100)).toEqual({ turn: -dragView("orbit", 100, 0).turn, tilt: -dragView("orbit", 0, -100).tilt });
});
