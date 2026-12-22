import { expect, test } from "bun:test";
import { shapeOf } from "./vehicle-shape";

test("cada tipo da planilha tem a sua silhueta", () => {
  const shapes = ["MOTO", "PICAPE 4X4", "PICAPE LEVE", "VEICULOS LEVES", "MUNCK", "SKY", "CAMINHÃO", "CARRETA", "OFICINA"].map((type) => shapeOf(type));
  expect(shapes).toEqual(["moto", "picape", "picape", "leve", "munck", "sky", "caminhao", "caminhao", "oficina"]);
});

test("escrita com espaço, minúscula ou sem acento dá no mesmo; tipo desconhecido vira carro leve", () => {
  expect(shapeOf(" munck ")).toBe("munck");
  expect(shapeOf("Caminhao")).toBe("caminhao");
  expect(shapeOf(undefined)).toBe("leve");
  expect(shapeOf("TRATOR")).toBe("leve");
});
