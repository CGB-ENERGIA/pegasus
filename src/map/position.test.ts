import { expect, test } from "bun:test";
import { hasPosition } from "./position";

test("posição 0,0 (veículo sem GPS) não conta como posição", () => {
  expect(hasPosition({ latitude: 0, longitude: 0 })).toBe(false);
});

test("coordenada real conta como posição; NaN não", () => {
  expect(hasPosition({ latitude: -5.5, longitude: -45.2 })).toBe(true);
  expect(hasPosition({ latitude: NaN, longitude: -45.2 })).toBe(false);
});
