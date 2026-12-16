import { expect, test } from "bun:test";
import { GROUP_ORDER, groupByProcess } from "./team-groups";

const v = (id: string, processo?: string) =>
  ({ id, team: processo === undefined ? undefined : { processo } }) as { id: string; team?: { processo: string } };

test("agrupa por processo na ordem GOMAN, GERE, GSTC, OUTROS", () => {
  const groups = groupByProcess([v("1", "GSTC"), v("2", "GOMAN"), v("3", "GERE"), v("4", "GSTC")]);
  expect(groups.map((g) => g.id)).toEqual(["GOMAN", "GERE", "GSTC", "OUTROS"]);
  expect(GROUP_ORDER).toEqual(["GOMAN", "GERE", "GSTC", "OUTROS"]);
  expect(groups.find((g) => g.id === "GSTC")!.vehicles.map((x) => x.id)).toEqual(["1", "4"]);
});

test("sem equipe e processo desconhecido vão para OUTROS", () => {
  const groups = groupByProcess([v("1"), v("2", "OBRAS"), v("3", ""), v("4", "GOMAN")]);
  expect(groups.find((g) => g.id === "OUTROS")!.vehicles.map((x) => x.id)).toEqual(["1", "2", "3"]);
  expect(groups.find((g) => g.id === "GOMAN")!.vehicles).toHaveLength(1);
});

test("ignora caixa e espaços no processo", () => {
  const groups = groupByProcess([v("1", " goman "), v("2", "Gere")]);
  expect(groups.find((g) => g.id === "GOMAN")!.vehicles).toHaveLength(1);
  expect(groups.find((g) => g.id === "GERE")!.vehicles).toHaveLength(1);
});

test("os quatro grupos existem mesmo vazios", () => {
  const groups = groupByProcess([]);
  expect(groups).toHaveLength(4);
  expect(groups.every((g) => g.vehicles.length === 0)).toBe(true);
});
