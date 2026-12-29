import { expect, test } from "bun:test";
import { cityLabel } from "./place-name";

test("município do SGPO com acento e sem gritar", () => {
  expect(cityLabel("SAO MATEUS DO MARANHAO")).toBe("São Mateus do Maranhão");
  expect(cityLabel("CIDADE NOVA DOS TESTES")).toBe("Cidade Nova dos Testes");
});
