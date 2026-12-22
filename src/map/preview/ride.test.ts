import { expect, test } from "bun:test";
import { buildRide } from "./ride";

const M = 1 / 111_195;
const place = (x: number, y: number, seconds: number, gapBefore = false) => ({
  longitude: (x * M), latitude: y * M, timestamp: seconds * 1000, gapBefore
});

test("anda na mesma velocidade de tela do começo ao fim e olha para onde vai", () => {
  const ride = buildRide([place(0, 0, 0), place(0, 1000, 100), place(1000, 1000, 200)])!;
  const middle = ride.at(ride.length / 4);
  expect(middle.latitude / M).toBeCloseTo(500, -1);
  expect(middle.heading).toBeCloseTo(0, 0);
  expect(middle.kmh).toBeCloseTo(36, 0);
  expect(ride.at((ride.length * 3) / 4).heading).toBeCloseTo(90, 0);
  expect(ride.at(ride.length).timestamp).toBe(200_000);
});

test("parada vira uma pausa curta com a duração dela", () => {
  const ride = buildRide([place(0, 0, 0), place(0, 1000, 100), place(0, 1005, 1300), place(0, 2000, 1400)])!;
  const poses = Array.from({ length: 200 }, (_, index) => ride.at((ride.length * index) / 199));
  const stopped = poses.filter((pose) => pose.stoppedMinutes);
  expect(stopped.length).toBeGreaterThan(3);
  expect(stopped[0].stoppedMinutes).toBe(20);
  expect(stopped.every((pose) => Math.abs(pose.latitude / M - 1000) < 10)).toBe(true);
});

test("buraco de sinal: passa direto para o lado de lá, avisando", () => {
  const ride = buildRide([place(0, 0, 0), place(0, 500, 60), place(9000, 500, 4000, true), place(9000, 1000, 4060)])!;
  const poses = Array.from({ length: 400 }, (_, index) => ride.at((ride.length * index) / 399));
  expect(poses.some((pose) => pose.longitude / M > 100 && pose.longitude / M < 8900)).toBe(false);
  expect(poses.some((pose) => pose.jumped)).toBe(true);
  expect(ride.length).toBeLessThan(1600);
});

test("o progresso de um horário e o horário do progresso batem", () => {
  const ride = buildRide([place(0, 0, 0), place(0, 1000, 100), place(1000, 1000, 200)])!;
  expect(ride.at(ride.when(150_000)).timestamp).toBeCloseTo(150_000, -3);
});

test("sem percurso não há passeio", () => {
  expect(buildRide([])).toBeNull();
  expect(buildRide([place(0, 0, 0)])).toBeNull();
  expect(buildRide([place(0, 0, 0), place(0, 3, 50)])).toBeNull();
});

test("as paradas do passeio dizem onde, quando e quanto durou", () => {
  const ride = buildRide([place(0, 0, 0), place(0, 1000, 100), place(0, 1005, 1300), place(0, 2000, 1400)])!;
  const [stop] = ride.stops();
  expect(stop.minutes).toBe(20);
  expect(stop.timestamp).toBe(100_000);
  expect(ride.at(stop.distance).stoppedMinutes).toBe(20);
  expect(ride.at(stop.distance).timestamp).toBeLessThan(110_000);
});
