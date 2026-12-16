import { expect, test } from "bun:test";
import { describeSelection, filterBySelection, selectionState, toggleSelection } from "./group-selection";

const v = (id: string, processo: string, base: string, sector?: string) => ({ id, sector, team: { processo, base } });
const frota = [
  v("1", "CONSTRUÇÃO", "BCB"),
  v("2", "CONSTRUÇÃO", "STI"),
  v("3", "SPOT - CONSTRUÇÃO", "BDC"),
  v("4", "PODA", "BCB"),
  v("5", "GERE", "BCB"),
  v("6", "GERE", "STI"),
  v("7", "GSTC", "BCB", "ADM")
];
const ids = (selection: string[]) => filterBySelection(frota, selection).map((x) => x.id);

test("nada marcado mostra todos", () => {
  expect(ids([])).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
});

test("grupo marcado mostra o grupo inteiro", () => {
  expect(ids(["GOMAN"])).toEqual(["1", "2", "3", "4"]);
});

test("subgrupo marcado não inclui o subgrupo de nome parecido", () => {
  expect(ids(["GOMAN/CONSTRUÇÃO"])).toEqual(["1", "2"]);
  expect(ids(["GOMAN/CONSTRUÇÃO - SPOT"])).toEqual(["3"]);
});

test("base de subgrupo e base de grupo comum", () => {
  expect(ids(["GOMAN/CONSTRUÇÃO/STI"])).toEqual(["2"]);
  expect(ids(["GERE/BCB"])).toEqual(["5"]);
});

test("várias marcações somam", () => {
  expect(ids(["GOMAN/PODA", "GERE/STI"])).toEqual(["4", "6"]);
});

test("o setor manda no grupo: veículo ADM entra em ADM, não em GSTC", () => {
  expect(ids(["ADM"])).toEqual(["7"]);
  expect(ids(["GSTC"])).toEqual([]);
});

test("estado da caixa: marcada pelo pai, parcial pelo filho, vazia fora", () => {
  expect(selectionState("GOMAN/CONSTRUÇÃO", ["GOMAN"])).toBe("checked");
  expect(selectionState("GOMAN", ["GOMAN/CONSTRUÇÃO/BCB"])).toBe("partial");
  expect(selectionState("GOMAN/CONSTRUÇÃO", ["GOMAN/CONSTRUÇÃO - SPOT"])).toBe("none");
});

test("marcar o pai absorve os filhos já marcados", () => {
  expect(toggleSelection(["GOMAN/PODA", "GERE/STI"], "GOMAN", frota).sort()).toEqual(["GERE/STI", "GOMAN"]);
});

test("desmarcar um filho de grupo marcado deixa os irmãos marcados", () => {
  expect(toggleSelection(["GOMAN"], "GOMAN/PODA", frota).sort()).toEqual(["GOMAN/CONSTRUÇÃO", "GOMAN/CONSTRUÇÃO - SPOT"]);
  expect(toggleSelection(["GOMAN"], "GOMAN/CONSTRUÇÃO/STI", frota).sort()).toEqual(["GOMAN/CONSTRUÇÃO - SPOT", "GOMAN/CONSTRUÇÃO/BCB", "GOMAN/PODA"]);
});

test("marcar todos os filhos vira o pai marcado", () => {
  expect(toggleSelection(["GERE/BCB"], "GERE/STI", frota)).toEqual(["GERE"]);
});

test("desmarcar o que está marcado remove", () => {
  expect(toggleSelection(["GERE"], "GERE", frota)).toEqual([]);
});

test("descrição legível do que está marcado", () => {
  expect(describeSelection(["GOMAN"])).toBe("GOMAN");
  expect(describeSelection(["GOMAN/CONSTRUÇÃO - SPOT"])).toBe("CONSTRUÇÃO - SPOT");
  expect(describeSelection(["GOMAN/CONSTRUÇÃO/STI"])).toBe("CONSTRUÇÃO › Santa Inês");
  expect(describeSelection(["GERE/BCB", "ADM"])).toBe("GERE › Bacabal, ADM");
  expect(describeSelection(["ADM", "PLA", "GERE", "GSTC"])).toBe("ADM, PLA e mais 2");
});
