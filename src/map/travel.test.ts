import { describe, expect, test } from "bun:test";
import { chooseKm, plausibleMeters, routeKm } from "./travel";

const at = (latitude: number, seconds: number) => ({ latitude, longitude: -45, timestamp: seconds * 1000 });

describe("trecho entre dois sinais", () => {
  test("falha de sinal na estrada conta: 8,9 km em 7 minutos é velocidade normal", () => {
    expect(plausibleMeters(at(-4, 0), at(-4.08, 7 * 60)) / 1000).toBeCloseTo(8.9, 1);
  });

  test("salto impossível é erro de GPS, longo ou curto", () => {
    expect(plausibleMeters(at(-4, 0), at(-5, 60))).toBe(0);
    expect(plausibleMeters(at(-4, 0), at(-4.0117, 20))).toBe(0); // 1,3 km em 20 s, medido no SNS7G49
    expect(plausibleMeters(at(-4, 5), at(-4.0117, 5))).toBe(0);
  });

  test("oscilação de poucos metros não depende do relógio", () => {
    expect(plausibleMeters(at(-4, 0), at(-4.001, 1))).toBeCloseTo(111, 0);
  });

  test("a soma do percurso ignora só o trecho impossível", () => {
    expect(routeKm([at(-4, 0), at(-4.02, 120), at(-9, 130), at(-4.02, 140), at(-4.04, 260)])).toBeCloseTo(4.4, 1);
  });
});

describe("hodômetro ou GPS", () => {
  test("hodômetro zerado com o veículo rodando: vale o GPS (UHY1J11, 11/12)", () => {
    expect(chooseKm(0, 229.4)).toEqual({ km: 229.4, byGps: true });
    expect(chooseKm(undefined, 40)).toEqual({ km: 40, byGps: true });
  });

  test("hodômetro bem abaixo do GPS: vale o GPS (ROU6D57, 11/12)", () => {
    expect(chooseKm(6.2, 249.6)).toEqual({ km: 249.6, byGps: true });
  });

  test("diferença pequena: vale o hodômetro", () => {
    expect(chooseKm(100, 104)).toEqual({ km: 100, byGps: false });
    expect(chooseKm(8, 11)).toEqual({ km: 8, byGps: false });
  });

  test("hodômetro maior fica: o GPS pode ter perdido sinal", () => {
    expect(chooseKm(122, 38.4)).toEqual({ km: 122, byGps: false });
    expect(chooseKm(60, undefined)).toEqual({ km: 60, byGps: false });
  });

  test("parado com o GPS oscilando continua em zero", () => {
    expect(chooseKm(0, 0.6)).toEqual({ km: 0, byGps: false });
    expect(chooseKm(undefined, undefined)).toEqual({ km: 0, byGps: false });
  });
});
