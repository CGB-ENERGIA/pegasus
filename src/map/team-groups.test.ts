import { expect, test } from "bun:test";
import { GROUP_ORDER, groupByBase, groupByProcess, splitByRunning } from "./team-groups";

const v = (id: string, processo?: string) =>
  ({ id, team: processo === undefined ? undefined : { processo } }) as { id: string; team?: { processo: string } };

test("grupos na ordem: operacionais, depois apoio, depois Outros", () => {
  expect(GROUP_ORDER).toEqual([
    "GOMAN", "GERE", "GSTC", "SPOT", "LEVANTADOR", "PODA", "LINHA VIVA", "QUALIDADE",
    "SESMT", "ADM", "FROTA", "TRANSPORTE", "PLA", "OUTROS"
  ]);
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

test("processos novos da frota têm grupo próprio", () => {
  const groups = groupByProcess([v("2", "LEVANTADOR"), v("3", "PODA"), v("4", "LINHA VIVA"), v("5", "QUALIDADE")]);
  for (const id of ["LEVANTADOR", "PODA", "LINHA VIVA", "QUALIDADE"]) {
    expect(groups.find((g) => g.id === id)!.vehicles).toHaveLength(1);
  }
  expect(groups.find((g) => g.id === "OUTROS")!.vehicles).toHaveLength(0);
});

test("'SPOT - CONSTRUÇÃO' conta como SPOT", () => {
  const groups = groupByProcess([v("1", "SPOT - CONSTRUÇÃO"), v("2", "spot - construção")]);
  expect(groups.find((g) => g.id === "SPOT")!.vehicles.map((x) => x.id)).toEqual(["1", "2"]);
});

test("todos os grupos existem mesmo vazios", () => {
  const groups = groupByProcess([]);
  expect(groups).toHaveLength(14);
  expect(groups.every((g) => g.vehicles.length === 0)).toBe(true);
});

const b = (id: string, base: string) => ({ id, team: { base } }) as { id: string; team: { base: string } };

test("subgrupos por base: nomes das cidades, ordem fixa e base vazia por último", () => {
  const groups = groupByBase([b("1", "PDT"), b("2", "BCB"), b("3", ""), b("4", "BCB"), b("5", "TODAS"), b("6", "XYZ")]);
  expect(groups.map((g) => g.label)).toEqual(["Bacabal", "Presidente Dutra", "XYZ", "Todas as bases", "Sem base"]);
  expect(groups[0].vehicles.map((x) => x.id)).toEqual(["2", "4"]);
});

test("nomes de todas as seis bases conhecidas", () => {
  const groups = groupByBase(["BCB", "STI", "ITM", "PDS", "PDT", "BDC"].map((code, i) => b(String(i), code)));
  expect(groups.map((g) => g.label)).toEqual(["Bacabal", "Santa Inês", "Itapecuru Mirim", "Pedreiras", "Presidente Dutra", "Barra do Corda"]);
});

test("sem veículos, nenhum subgrupo aparece", () => {
  expect(groupByBase([])).toEqual([]);
});

test("separa quem rodou de quem não rodou, mantendo a ordem", () => {
  const xs = [
    { id: "1", moved: true },
    { id: "2", moved: false },
    { id: "3", moved: true },
    { id: "4", moved: false }
  ];
  const { running, idle } = splitByRunning(xs, (x) => x.moved);
  expect(running.map((x) => x.id)).toEqual(["1", "3"]);
  expect(idle.map((x) => x.id)).toEqual(["2", "4"]);
});

test("CONSTRUÇÃO é GOMAN: o processo CONSTRUÇÃO cai no grupo GOMAN", () => {
  const groups = groupByProcess([v("1", "CONSTRUÇÃO"), v("2", "GOMAN")]);
  expect(groups.find((g) => g.id === "GOMAN")!.vehicles.map((x) => x.id)).toEqual(["1", "2"]);
  expect(GROUP_ORDER as readonly string[]).not.toContain("CONSTRUÇÃO");
});

test("setor ADM da frota vai para ADM, mesmo com processo operacional", () => {
  const admGomanSetor = { id: "1", team: { processo: "GOMAN" }, sector: "ADM" };
  const admConstrucao = { id: "2", team: { processo: "CONSTRUÇÃO" }, sector: "ADM" };
  const operacional = { id: "3", team: { processo: "GOMAN" }, sector: "OPERACIONAL" };
  const groups = groupByProcess([admGomanSetor, admConstrucao, operacional]);
  expect(groups.find((g) => g.id === "ADM")!.vehicles.map((x) => x.id)).toEqual(["1", "2"]);
  expect(groups.find((g) => g.id === "GOMAN")!.vehicles.map((x) => x.id)).toEqual(["3"]);
});
