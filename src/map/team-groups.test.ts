import { expect, test } from "bun:test";
import { GROUP_ORDER, groupByProcess } from "./team-groups";

const v = (id: string, processo?: string) =>
  ({ id, team: processo === undefined ? undefined : { processo } }) as { id: string; team?: { processo: string } };

test("grupos na ordem: operacionais, depois apoio, depois Outros", () => {
  expect(GROUP_ORDER).toEqual(["GOMAN", "GERE", "GSTC", "SPOT", "SESMT", "ADM", "FROTA", "TRANSPORTE", "PLA", "OUTROS"]);
  const groups = groupByProcess([v("1", "GSTC"), v("2", "GOMAN"), v("3", "GERE"), v("4", "GSTC"), v("5", "SPOT")]);
  expect(groups.map((g) => g.id)).toEqual([...GROUP_ORDER]);
  expect(groups.find((g) => g.id === "GSTC")!.vehicles.map((x) => x.id)).toEqual(["1", "4"]);
  expect(groups.find((g) => g.id === "SPOT")!.vehicles.map((x) => x.id)).toEqual(["5"]);
});

test("cada processo de apoio tem o seu grupo", () => {
  const groups = groupByProcess([v("1", "SESMT"), v("2", "ADM"), v("3", "FROTA"), v("4", "TRANSPORTE"), v("5", "PLA")]);
  for (const id of ["SESMT", "ADM", "FROTA", "TRANSPORTE", "PLA"]) {
    expect(groups.find((g) => g.id === id)!.vehicles).toHaveLength(1);
  }
  expect(groups.find((g) => g.id === "OUTROS")!.vehicles).toHaveLength(0);
});

test("sem equipe e processo desconhecido vão para OUTROS", () => {
  const groups = groupByProcess([v("1"), v("2", "OBRAS"), v("3", ""), v("4", "GOMAN")]);
  expect(groups.find((g) => g.id === "OUTROS")!.vehicles.map((x) => x.id)).toEqual(["1", "2", "3"]);
  expect(groups.find((g) => g.id === "GOMAN")!.vehicles).toHaveLength(1);
});

test("ignora caixa e espaços no processo", () => {
  const groups = groupByProcess([v("1", " goman "), v("2", "Gere"), v("3", "spot "), v("4", " adm")]);
  expect(groups.find((g) => g.id === "GOMAN")!.vehicles).toHaveLength(1);
  expect(groups.find((g) => g.id === "GERE")!.vehicles).toHaveLength(1);
  expect(groups.find((g) => g.id === "SPOT")!.vehicles).toHaveLength(1);
  expect(groups.find((g) => g.id === "ADM")!.vehicles).toHaveLength(1);
});

test("todos os grupos existem mesmo vazios", () => {
  const groups = groupByProcess([]);
  expect(groups).toHaveLength(10);
  expect(groups.every((g) => g.vehicles.length === 0)).toBe(true);
});
