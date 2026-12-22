import { expect, test } from "bun:test";
import { buildRoadGraph, matchRoute, type TimedPlace } from "./road-graph";

const origin = { latitude: -4, longitude: -44 };
const M = 1 / 111_195;
/** Metros a leste e ao norte da origem. */
const at = (x: number, y: number): [number, number] => [-44 + (x * M) / Math.cos((4 * Math.PI) / 180), -4 + y * M];
const sign = (x: number, y: number, seconds: number, extra: Partial<TimedPlace> = {}): TimedPlace => {
  const [longitude, latitude] = at(x, y);
  return { longitude, latitude, timestamp: seconds * 1000, ...extra };
};
const metres = (point: { longitude: number; latitude: number }) => ({
  x: ((point.longitude + 44) * Math.cos((4 * Math.PI) / 180)) / M,
  y: (point.latitude + 4) / M
});

test("dois sinais em ruas diferentes: o caminho vira na esquina em vez de cortar o quarteirão", () => {
  const graph = buildRoadGraph([[at(0, 0), at(300, 0)], [at(300, 0), at(300, 300)]], origin);
  const path = matchRoute([sign(100, 4, 0), sign(296, 200, 40)], graph).map(metres);
  expect(path.some(({ x, y }) => Math.abs(x - 300) < 3 && Math.abs(y) < 3)).toBe(true);
  expect(path.every(({ x, y }) => Math.abs(y) < 3 || Math.abs(x - 300) < 3)).toBe(true);
});

test("rua que chega no meio de outra (sem ponto em comum) também conecta", () => {
  const graph = buildRoadGraph([[at(0, 0), at(600, 0)], [at(250, 1), at(250, 300)]], origin);
  const path = matchRoute([sign(50, 0, 0), sign(250, 200, 40)], graph).map(metres);
  expect(path.some(({ x, y }) => Math.abs(x - 250) < 4 && Math.abs(y) < 4)).toBe(true);
});

test("o horário anda junto com a distância", () => {
  const graph = buildRoadGraph([[at(0, 0), at(200, 0), at(400, 0)]], origin);
  const path = matchRoute([sign(0, 0, 0), sign(400, 0, 40)], graph);
  const middle = path.find((point) => Math.abs(metres(point).x - 200) < 2)!;
  expect(middle.timestamp).toBeCloseTo(20_000, -2);
  expect(path[path.length - 1].timestamp).toBe(40_000);
});

test("longe de qualquer rua, ou com volta absurda pelas ruas, fica o próprio sinal", () => {
  const far = buildRoadGraph([[at(0, 5000), at(300, 5000)]], origin);
  const points = [sign(0, 0, 0), sign(200, 0, 40)];
  expect(matchRoute(points, far).map(metres).map(({ x }) => Math.round(x))).toEqual([0, 200]);
  // Duas ruas paralelas que só se ligam 4 km adiante.
  const loop = buildRoadGraph([[at(0, 0), at(4000, 0), at(4000, 100), at(0, 100)]], origin);
  const path = matchRoute([sign(100, 0, 0), sign(100, 100, 30)], loop);
  expect(path.map(metres).every(({ x }) => x < 200)).toBe(true);
});

test("trecho longo de rodovia com curva segue a rodovia", () => {
  const curve = Array.from({ length: 41 }, (_, index) => at(index * 300, 1500 * Math.sin((index / 40) * Math.PI)));
  const path = matchRoute([sign(0, 0, 0), sign(12_000, 0, 700)], buildRoadGraph([curve], origin)).map(metres);
  expect(path.length).toBeGreaterThan(35);
  expect(Math.max(...path.map(({ y }) => y))).toBeCloseTo(1500, -1);
});

test("buraco de sinal continua sendo buraco", () => {
  const graph = buildRoadGraph([[at(0, 0), at(3000, 0)]], origin);
  const path = matchRoute([sign(0, 0, 0), sign(100, 0, 20), sign(2000, 0, 2000, { gapBefore: true })], graph);
  expect(path.filter((point) => point.gapBefore)).toHaveLength(1);
  expect(metres(path[path.length - 1]).x).toBeCloseTo(2000, 0);
});
