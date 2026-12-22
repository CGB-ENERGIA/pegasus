import { expect, test } from "bun:test";
import { keepsSelection, withOpened } from "./open-vehicle";

const [a, b, hidden] = [{ id: "a" }, { id: "b" }, { id: "reserva" }];

test("veículo fora dos filtros só continua aberto quando foi pedido por outra página", () => {
  expect(keepsSelection("a", [a, b], null)).toBe(true);
  expect(keepsSelection("reserva", [a, b], null)).toBe(false);
  expect(keepsSelection("reserva", [a, b], "reserva")).toBe(true);
  // Pedir um não segura outro.
  expect(keepsSelection("reserva", [a, b], "a")).toBe(false);
});

test("o mapa mostra o veículo aberto, sem repetir quem já está nele", () => {
  expect(withOpened([a], [a, b], [a, b, hidden], "b", null)).toEqual([a, b]);
  expect(withOpened([a], [a, b], [a, b, hidden], "a", null)).toEqual([a]);
  expect(withOpened([a], [a, b], [a, b, hidden], "reserva", null)).toEqual([a]);
  expect(withOpened([a], [a, b], [a, b, hidden], "reserva", "reserva")).toEqual([a, hidden]);
  expect(withOpened([a], [a, b], [a, b, hidden], null, null)).toEqual([a]);
});
