import { expect, test } from "bun:test";
import { GROUP_ORDER, groupByProcess } from "./team-groups";

const v = (id: string, processo?: string) =>
  ({ id, team: processo === undefined ? undefined : { processo } }) as { id: string; team?: { processo: string } };

test("agrupa por processo na ordem GOMAN, GERE, GSTC, SPOT, OUTROS", () => {
  const groups = groupByProcess([v("1", "GSTC"), v("2", "GOMAN"), v("3", "GERE"), v("4", "GSTC"), v("5", "SPOT")]);
  expect(groups.map((g) => g.id)).toEqual(["GOMAN", "GERE", "GSTC", "SPOT", "OUTROS"]);
  expect(GROUP_ORDER).toEqual(["GOMAN", "GERE", "GSTC", "SPOT", "OUTROS"]);
  expect(groups.find((g) => g.id === "GSTC")!.vehicles.map((x) => x.id)).toEqual(["1", "4"]);
  expect(groups.find((g) => g.id === "SPOT")!.vehicles.map((x) => x.id)).toEqual(["5"]);
});

test("sem equipe e processo de frota fora dos grupos vão para OUTROS", () => {
  const groups = groupByProcess([v("1"), v("2", "FROTA"), v("3", ""), v("4", "ADM"), v("5", "GOMAN")]);
  expect(groups.find((g) => g.id === "OUTROS")!.vehicles.map((x) => x.id)).toEqual(["1", "2", "3", "4"]);
  expect(groups.find((g) => g.id === "GOMAN")!.vehicles).toHaveLength(1);
});

test("ignora caixa e espaços no processo", () => {
  const groups = groupByProcess([v("1", " goman "), v("2", "Gere"), v("3", "spot ")]);
  expect(groups.find((g) => g.id === "GOMAN")!.vehicles).toHaveLength(1);
  expect(groups.find((g) => g.id === "GERE")!.vehicles).toHaveLength(1);
  expect(groups.find((g) => g.id === "SPOT")!.vehicles).toHaveLength(1);
});

test("os cinco grupos existem mesmo vazios", () => {
  const groups = groupByProcess([]);
  expect(groups).toHaveLength(5);
  expect(groups.every((g) => g.vehicles.length === 0)).toBe(true);
});
