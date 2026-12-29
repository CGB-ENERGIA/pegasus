import { expect, test } from "bun:test";
import { devicePlate } from "./import-shared";

test("o campo da placa vale quando é placa; com o modelo no lugar, vale a placa do nome", () => {
  expect(devicePlate("SOD4F46", "SOD4F46 - MA-BCB-O007M - 12345")).toBe("SOD4F46");
  expect(devicePlate("CRX3N", "SMP0E74 -SUPERV FROTA- 40928")).toBe("SMP0E74");
  expect(devicePlate("", "SMP0E74 -SUPERV FROTA- 40928")).toBe("SMP0E74");
  expect(devicePlate("XXX", "GERENTE OPERACIONAL")).toBe("XXX");
  expect(devicePlate(undefined, "GERENTE OPERACIONAL")).toBeUndefined();
});
