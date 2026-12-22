import { expect, test } from "bun:test";
import { placeName } from "./places";

test("dentro da cidade vale o nome; fora, a distância até a mais próxima", () => {
  expect(placeName({ latitude: -4.232, longitude: -44.781 })).toBe("Bacabal");
  expect(placeName({ latitude: -4.31, longitude: -44.33 })).toBe("a 7 km de Peritoró");
});

test("sem cidade por perto ou sem posição, não inventa", () => {
  expect(placeName({ latitude: 10, longitude: -30 })).toBeNull();
  expect(placeName(null)).toBeNull();
});
