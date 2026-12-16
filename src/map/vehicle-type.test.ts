import { expect, test } from "bun:test";
import { filterMotos, isMoto } from "./vehicle-type";

const v = (id: string, vehicleType?: string) => ({ id, vehicleType });

test("reconhece moto pelo tipo da frota, sem diferenciar caixa", () => {
  expect(isMoto(v("1", "MOTO"))).toBe(true);
  expect(isMoto(v("2", " moto "))).toBe(true);
  expect(isMoto(v("3", "MUNCK"))).toBe(false);
  expect(isMoto(v("4"))).toBe(false);
});

test("sem a opção marcada, motos saem da lista; com ela, ficam", () => {
  const frota = [v("1", "MOTO"), v("2", "MUNCK"), v("3")];
  expect(filterMotos(frota, false).map((x) => x.id)).toEqual(["2", "3"]);
  expect(filterMotos(frota, true).map((x) => x.id)).toEqual(["1", "2", "3"]);
});
