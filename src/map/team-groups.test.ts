import { expect, test } from "bun:test";
import { filterOptionalGroups, GOMAN_SUBGROUPS, GROUP_ORDER, groupByBase, groupByProcess, groupBySubProcess, groupIdOf, hideEmptyGroups, isAdminRole, isReserveRole, isTat, sortByPrefix, splitByRunning } from "./team-groups";

test("grupos sem veículos ficam ocultos (SPOT e Levantadores zerados não aparecem)", () => {
  const groups = groupByProcess([{ id: "1", team: { processo: "GOMAN" } }] as Array<{ id: string; team: { processo: string } }>);
  expect(hideEmptyGroups(groups).map((group) => group.id)).toEqual(["GOMAN"]);
});

const v = (id: string, processo?: string) =>
  ({ id, team: processo === undefined ? undefined : { processo } }) as { id: string; team?: { processo: string } };

test("grupos na ordem: operacionais, depois apoio, depois Outros", () => {
  expect([...GROUP_ORDER]).toEqual(["GOMAN", "GERE", "GSTC", "ADM", "PLA", "SPOT", "LEVANTADOR", "FROTA", "TRANSPORTE", "RESERVA", "OUTROS"]);
  const groups = groupByProcess([v("1", "GSTC"), v("2", "GOMAN"), v("3", "GERE"), v("4", "GSTC"), v("5", "SPOT")]);
  expect(groups.map((g) => g.id)).toEqual([...GROUP_ORDER]);
  expect(groups.find((g) => g.id === "GSTC")!.vehicles.map((x) => x.id)).toEqual(["1", "4"]);
  expect(groups.find((g) => g.id === "SPOT")!.vehicles.map((x) => x.id)).toEqual(["5"]);
});

test("cada processo de apoio tem o seu grupo (SESMT vai para ADM)", () => {
  const groups = groupByProcess([v("1", "SESMT"), v("2", "ADM"), v("3", "FROTA"), v("4", "TRANSPORTE"), v("5", "PLA")]);
  expect(groups.find((g) => g.id === "ADM")!.vehicles).toHaveLength(2);
  for (const id of ["FROTA", "TRANSPORTE", "PLA"]) {
    expect(groups.find((g) => g.id === id)!.vehicles).toHaveLength(1);
  }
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

test("levantadores têm grupo próprio; poda, linha viva e qualidade ficam em GOMAN", () => {
  const groups = groupByProcess([v("2", "LEVANTADOR"), v("3", "PODA"), v("4", "LINHA VIVA"), v("5", "QUALIDADE")]);
  expect(groups.find((g) => g.id === "LEVANTADOR")!.vehicles).toHaveLength(1);
  expect(groups.find((g) => g.id === "GOMAN")!.vehicles).toHaveLength(3);
});

test("'SPOT - CONSTRUÇÃO' fica em GOMAN, como subgrupo", () => {
  const groups = groupByProcess([v("1", "SPOT - CONSTRUÇÃO"), v("2", "spot - construção")]);
  expect(groups.find((g) => g.id === "GOMAN")!.vehicles.map((x) => x.id)).toEqual(["1", "2"]);
  expect(groups.find((g) => g.id === "SPOT")!.vehicles).toHaveLength(0);
});

test("todos os grupos existem mesmo vazios", () => {
  const groups = groupByProcess([]);
  expect(groups).toHaveLength(11);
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


const t = (id: string, processo: string, sector?: string) => ({ id, team: { processo }, sector });

test("ordem dos grupos: GOMAN, GERE, GSTC, ADM, PLA, depois os demais", () => {
  expect([...GROUP_ORDER]).toEqual(["GOMAN", "GERE", "GSTC", "ADM", "PLA", "SPOT", "LEVANTADOR", "FROTA", "TRANSPORTE", "RESERVA", "OUTROS"]);
});

test("SESMT entra em ADM; setor ADM manda sobre o processo", () => {
  expect(groupIdOf(t("1", "SESMT"))).toBe("ADM");
  expect(groupIdOf(t("2", "GOMAN", "ADM"))).toBe("ADM");
  expect(groupIdOf(t("3", "GERE", "OPERACIONAL"))).toBe("GERE");
});

test("processos de construção, poda, linha viva e qualidade ficam dentro de GOMAN", () => {
  expect(groupIdOf(t("1", "CONSTRUÇÃO"))).toBe("GOMAN");
  expect(groupIdOf(t("2", "SPOT - CONSTRUÇÃO"))).toBe("GOMAN");
  expect(groupIdOf(t("3", "PODA"))).toBe("GOMAN");
  expect(groupIdOf(t("4", "LINHA VIVA"))).toBe("GOMAN");
  expect(groupIdOf(t("5", "QUALIDADE"))).toBe("GOMAN");
  expect(groupIdOf(t("6", "LEVANTADOR"))).toBe("LEVANTADOR");
});

test("subgrupos do GOMAN: CONSTRUÇÃO, CONSTRUÇÃO - SPOT, LINHA VIVA, PODA, QUALIDADE e GOMAN, só os que têm veículos", () => {
  const subs = groupBySubProcess([t("1", "PODA"), t("2", "CONSTRUÇÃO"), t("3", "SPOT - CONSTRUÇÃO"), t("4", "GOMAN"), t("5", "QUALIDADE"), t("6", "LINHA VIVA")]);
  expect(subs.map((s) => s.label)).toEqual(["GOMAN", "CONSTRUÇÃO", "CONSTRUÇÃO - SPOT", "LINHA VIVA", "PODA", "QUALIDADE"]);
  expect(GOMAN_SUBGROUPS).toEqual(["GOMAN", "CONSTRUÇÃO", "CONSTRUÇÃO - SPOT", "LINHA VIVA", "PODA", "QUALIDADE"]);
  expect(groupBySubProcess([t("1", "PODA")]).map((s) => s.label)).toEqual(["PODA"]);
});

test("agrupamento completo continua somando todos os veículos", () => {
  const vs = [t("1", "CONSTRUÇÃO"), t("2", "SESMT"), t("3", "FROTA"), t("4", "GERE"), t("5", "")];
  const total = groupByProcess(vs).reduce((n, g) => n + g.vehicles.length, 0);
  expect(total).toBe(5);
});

test("grupos opcionais (frota, transporte, outros) só entram quando marcados", () => {
  const vs = [t("1", "FROTA"), t("2", "TRANSPORTE"), t("3", ""), t("4", "GERE")];
  expect(filterOptionalGroups(vs, []).map((x) => x.id)).toEqual(["4"]);
  expect(filterOptionalGroups(vs, ["FROTA"]).map((x) => x.id)).toEqual(["1", "4"]);
  expect(filterOptionalGroups(vs, ["FROTA", "TRANSPORTE", "RESERVA", "OUTROS"]).map((x) => x.id)).toEqual(["1", "2", "3", "4"]);
});

test("setor RESERVA vai para o grupo Reservas, mesmo com processo operacional", () => {
  expect(groupIdOf({ team: { processo: "CONSTRUÇÃO" }, sector: "RESERVA" })).toBe("RESERVA");
  expect(groupIdOf({ team: { processo: "GOMAN" }, sector: "OPERACIONAL" })).toBe("GOMAN");
  expect(groupIdOf({ team: { processo: "CONSTRUÇÃO" }, sector: "ADM" })).toBe("ADM");
  expect(filterOptionalGroups([{ team: { processo: "GERE" }, sector: "RESERVA" }], []).length).toBe(0);
  expect(filterOptionalGroups([{ team: { processo: "GERE" }, sector: "RESERVA" }], ["RESERVA"]).length).toBe(1);
});

test("ordena por prefixo da equipe em ordem crescente (numérica), sem equipe por último", () => {
  const vs = [
    { id: "1", team: { prefix: "MA-BCB-T001M" } },
    { id: "2", team: { prefix: "MA-BCB-O010M" } },
    { id: "3" },
    { id: "4", team: { prefix: "MA-BCB-O002M" } }
  ];
  expect(sortByPrefix(vs).map((x) => x.id)).toEqual(["4", "2", "1", "3"]);
});

test("selo TAT: prefixos com T seguido de três dígitos (ex.: MA-BCB-T001M)", () => {
  expect(isTat("MA-BCB-T001M")).toBe(true);
  expect(isTat("MA-BCB-O001M")).toBe(false);
  expect(isTat(undefined)).toBe(false);
});

test("cargo TÉCNICO DE PLANEJAMENTO é administrativo (ADM), mesmo com setor operacional", () => {
  expect(isAdminRole("TÉCNICO DE PLANEJAMENTO")).toBe(true);
  expect(isAdminRole("tecnico de planejamento")).toBe(true);
  expect(isAdminRole("TECNICO DE OBRAS")).toBe(true);
  expect(isAdminRole("COORDENADOR OPERACIONAL")).toBe(true);
  expect(isAdminRole("SUPERVISOR OPERACIONAL")).toBe(true);
  expect(isAdminRole("GERENTE OPERACIONAL")).toBe(true);
  expect(isAdminRole("FISCAL OPERACIONAL")).toBe(false);
  expect(isAdminRole("LEVANTADOR")).toBe(false);
  expect(isAdminRole("MA-BCB-O001M")).toBe(false);
});

test("cargo RESERVA (prefixo da frota) é reserva, mesmo com setor operacional", () => {
  expect(isReserveRole("RESERVA")).toBe(true);
  expect(isReserveRole(" reserva ")).toBe(true);
  expect(isReserveRole("MA-BCB-O001M")).toBe(false);
  expect(isReserveRole("LEVANTADOR")).toBe(false);
});
