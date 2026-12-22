import { expect, test } from "bun:test";
import { createGlider, type GlideSpot } from "./glide";

const T = 1_800_000_000_000;
const sec = 1000;
// 0,001° ≈ 111 m
const spot = (longitude: number, latitude: number, at: number, extra: Partial<GlideSpot> = {}): GlideSpot => ({
  id: "a", longitude, latitude, heading: 0, lastUpdate: at, status: "moving", ...extra
});

test("anda do lugar antigo ao novo, chega e fica; nunca passa do último sinal", () => {
  const glider = createGlider();
  glider.update([spot(-44, -4, T)], T);
  expect(glider.at("a", T)).toMatchObject({ longitude: -44, latitude: -4 });
  glider.update([spot(-44, -3.996, T + 40 * sec)], T + 45 * sec);
  const middle = glider.at("a", T + 50 * sec)!;
  expect(middle.latitude).toBeCloseTo(-3.998, 4);
  expect(glider.at("a", T + 55 * sec)!.latitude).toBeCloseTo(-3.996, 6);
  expect(glider.at("a", T + 900 * sec)!.latitude).toBeCloseTo(-3.996, 6);
  expect(glider.active(T + 50 * sec)).toBe(true);
  expect(glider.active(T + 90 * sec)).toBe(false);
});

test("segue os pontos do rastro e vira na esquina", () => {
  const glider = createGlider();
  glider.update([spot(-44, -4, T)], T);
  // Norte e depois leste.
  const trail: GlideSpot["trail"] = [[-44, -4, T], [-44, -3.997, T + 20 * sec], [-43.997, -3.997, T + 40 * sec]];
  glider.update([spot(-43.997, -3.997, T + 40 * sec, { heading: 90, trail })], T + 45 * sec);
  const north = glider.at("a", T + 48 * sec)!;
  const east = glider.at("a", T + 52 * sec)!;
  expect(north.longitude).toBeCloseTo(-44, 5);
  expect(Math.abs(north.heading)).toBeLessThan(5);
  expect(east.latitude).toBeCloseTo(-3.997, 5);
  expect(Math.abs(east.heading - 90)).toBeLessThan(5);
  expect(glider.at("a", T + 50 * sec)!.heading).toBeGreaterThan(20);
  expect(glider.at("a", T + 50 * sec)!.heading).toBeLessThan(70);
});

test("sinal novo no meio do caminho: continua de onde está, sem pular", () => {
  const glider = createGlider();
  glider.update([spot(-44, -4, T)], T);
  glider.update([spot(-44, -3.996, T + 40 * sec)], T + 40 * sec);
  const before = glider.at("a", T + 45 * sec)!;
  glider.update([spot(-44, -3.992, T + 80 * sec)], T + 45 * sec);
  const after = glider.at("a", T + 45 * sec)!;
  expect(before.latitude).toBeLessThan(-3.997);
  expect(after.latitude).toBeCloseTo(before.latitude, 7);
  expect(glider.at("a", T + 200 * sec)!.latitude).toBeCloseTo(-3.992, 6);
});

test("buraco de sinal, salto impossível ou volta no tempo: vai direto ao lugar", () => {
  for (const next of [spot(-44, -3.99, T + 400 * sec), spot(-43, -3, T + 30 * sec), spot(-44, -3.99, T - 5 * sec)]) {
    const glider = createGlider();
    glider.update([spot(-44, -4, T)], T);
    glider.update([next], T + 45 * sec);
    expect(glider.at("a", T + 45 * sec)).toMatchObject({ longitude: next.longitude, latitude: next.latitude });
    expect(glider.active(T + 45 * sec)).toBe(false);
  }
});

test("a mesma posição de novo não recomeça o movimento", () => {
  const glider = createGlider();
  glider.update([spot(-44, -4, T)], T);
  const next = spot(-44, -3.996, T + 40 * sec);
  glider.update([next], T + 40 * sec);
  const expected = glider.at("a", T + 47 * sec)!;
  glider.update([{ ...next }], T + 43 * sec);
  expect(glider.at("a", T + 47 * sec)).toEqual(expected);
});

test("ao abrir o mapa, quem está andando já refaz o último trecho do rastro", () => {
  const glider = createGlider();
  glider.update([spot(-44, -3.996, T, { trail: [[-44, -4, T - 50 * sec], [-44, -3.996, T]] })], T);
  expect(glider.at("a", T)!.latitude).toBeCloseTo(-4, 6);
  expect(glider.at("a", T + 60 * sec)!.latitude).toBeCloseTo(-3.996, 6);
});

test("sem animação, sempre no último sinal", () => {
  const glider = createGlider(true);
  glider.update([spot(-44, -4, T)], T);
  glider.update([spot(-44, -3.996, T + 40 * sec)], T + 40 * sec);
  expect(glider.at("a", T + 41 * sec)!.latitude).toBe(-3.996);
});

test("avisa quem começou a andar e quem parou; primeira leitura e perda de sinal não contam", () => {
  const glider = createGlider();
  expect(glider.update([spot(-44, -4, T, { status: "stopped" })], T)).toEqual([]);
  expect(glider.update([spot(-44, -4, T + sec)], T + sec)).toEqual([{ id: "a", status: "moving" }]);
  expect(glider.update([spot(-44, -4, T + 2 * sec, { status: "offline" })], T + 2 * sec)).toEqual([]);
  expect(glider.update([spot(-44, -4, T + 3 * sec)], T + 3 * sec)).toEqual([]);
  expect(glider.update([spot(-44, -4, T + 4 * sec, { status: "stopped" })], T + 4 * sec)).toEqual([{ id: "a", status: "stopped" }]);
});

test("parar no meio do trecho avisa uma vez só e não faz o carro pular", () => {
  const glider = createGlider();
  glider.update([spot(-44, -4, T)], T);
  glider.update([spot(-44, -3.996, T + 40 * sec)], T + 40 * sec);
  const before = glider.at("a", T + 45 * sec)!;
  const parked = spot(-44, -3.996, T + 45 * sec, { status: "stopped" });
  expect(glider.update([parked], T + 45 * sec)).toEqual([{ id: "a", status: "stopped" }]);
  expect(glider.at("a", T + 45 * sec)!.latitude).toBeCloseTo(before.latitude, 9);
  expect(glider.update([{ ...parked }], T + 46 * sec)).toEqual([]);
});

test("o rastro acompanha o carro: só o que ele já percorreu na tela", () => {
  const glider = createGlider();
  glider.update([spot(-44, -4, T)], T);
  const trail: GlideSpot["trail"] = [[-44, -4.002, T - 40 * sec], [-44, -4, T], [-44, -3.996, T + 40 * sec]];
  const next = spot(-44, -3.996, T + 40 * sec, { trail });
  glider.update([next], T + 40 * sec);
  expect(glider.travelled(next, T + 45 * sec)).toEqual(trail.slice(0, 2));
  expect(glider.travelled(next, T + 200 * sec)).toEqual(trail);
});

test("chega ao último sinal em até 10 segundos, mesmo com sinais espaçados", () => {
  const glider = createGlider();
  glider.update([spot(-44, -4, T)], T);
  glider.update([spot(-44, -3.97, T + 200 * sec)], T + 200 * sec);
  expect(glider.active(T + 209 * sec)).toBe(true);
  expect(glider.at("a", T + 210 * sec)!.latitude).toBe(-3.97);
  const opened = createGlider();
  opened.update([spot(-44, -3.996, T, { trail: [[-44, -4, T - 200 * sec], [-44, -3.996, T]] })], T);
  expect(opened.at("a", T + 10 * sec)!.latitude).toBe(-3.996);
});
