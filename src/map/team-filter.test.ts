import { expect, test } from "bun:test";
import { describeFilters, applyTeamFilters, countRodaram, filterOptions, hasActiveFilters, NO_FILTERS, normalizeFilters } from "./team-filter";

const t = (gerencia: string, coordenador: string, supervisor: string, processo: string) => ({
  prefix: "P",
  name: "N",
  responsavel: "R",
  supervisor,
  coordenador,
  gerencia,
  base: "STI",
  processo
});
const v = (id: string, team?: ReturnType<typeof t>, km = 0, vehicleType?: string) => ({
  id,
  imei: id,
  name: id,
  plate: id,
  driver: "",
  status: "stopped" as const,
  speed: 0,
  latitude: 1,
  longitude: 1,
  heading: 0,
  lastUpdate: 0,
  stoppedMinutes: 0,
  distanceTodayKm: km,
  route: [],
  stops: [],
  repeatedSegments: 0,
  team,
  vehicleType
});
const frota = [
  v("a", t("JAMERSON", "AFONSO", "JORDEN", "GSTC"), 10),
  v("b", t("JAMERSON", "PAULO", "ANA", "GOMAN")),
  v("c", t("CESAR AUGUSTO", "LUIS", "RUI", "GERE"), 5),
  v("d")
];

test("sem filtro devolve todos, inclusive sem equipe", () => {
  expect(applyTeamFilters(frota, NO_FILTERS)).toHaveLength(4);
  expect(hasActiveFilters(NO_FILTERS)).toBe(false);
});

test("com filtro, quem não tem equipe sai", () => {
  expect(applyTeamFilters(frota, { ...NO_FILTERS, gerencia: "JAMERSON" }).map((x) => x.id)).toEqual(["a", "b"]);
  expect(applyTeamFilters(frota, { ...NO_FILTERS, gerencia: "JAMERSON", supervisor: "ANA" }).map((x) => x.id)).toEqual(["b"]);
  expect(hasActiveFilters({ ...NO_FILTERS, supervisor: "ANA" })).toBe(true);
});

test("opções em cascata", () => {
  expect(filterOptions(frota, NO_FILTERS).gerencias).toEqual(["CESAR AUGUSTO", "JAMERSON"]);
  const o = filterOptions(frota, { ...NO_FILTERS, gerencia: "JAMERSON" });
  expect(o.coordenadores).toEqual(["AFONSO", "PAULO"]);
  expect(o.supervisores).toEqual(["ANA", "JORDEN"]);
  expect("processos" in o).toBe(false);
  expect(filterOptions(frota, { ...NO_FILTERS, gerencia: "JAMERSON", coordenador: "AFONSO" }).supervisores).toEqual(["JORDEN"]);
});

test("opções ignoram valores vazios", () => {
  const sem = [v("x", t("G", "C", "", "GSTC"))];
  expect(filterOptions(sem, NO_FILTERS).supervisores).toEqual([]);
});

test("normalizeFilters descarta seleção que deixou de existir", () => {
  const o = filterOptions(frota, { ...NO_FILTERS, gerencia: "JAMERSON" });
  expect(normalizeFilters({ ...NO_FILTERS, gerencia: "JAMERSON", coordenador: "LUIS" }, o).coordenador).toBeNull();
  expect(
    normalizeFilters({ ...NO_FILTERS, gerencia: "SUMIU" }, filterOptions(frota, NO_FILTERS)).gerencia
  ).toBeNull();
});

test("normalizeFilters mantém o que continua válido e limpa os níveis abaixo do que caiu", () => {
  const o = filterOptions(frota, NO_FILTERS);
  const antigo = { ...NO_FILTERS, gerencia: "SUMIU", coordenador: "AFONSO", supervisor: "JORDEN" };
  expect(normalizeFilters(antigo, o)).toEqual(NO_FILTERS);
  const valido = { ...NO_FILTERS, gerencia: "JAMERSON", coordenador: "AFONSO", supervisor: "JORDEN" };
  expect(normalizeFilters(valido, filterOptions(frota, valido))).toEqual(valido);
});

test("countRodaram usa a regra de movimento do sistema", () => {
  expect(countRodaram(frota)).toEqual({ rodaram: 2, naoRodaram: 2 });
});

test("um filtro Tipo salvo por uma versão antiga não filtra mais nada", () => {
  const antigo = { ...NO_FILTERS, processo: "GERE", tipo: "GERE" } as unknown as typeof NO_FILTERS;
  expect(applyTeamFilters(frota, antigo)).toHaveLength(4);
  expect(hasActiveFilters(antigo)).toBe(false);
});

test("resumo dos filtros de equipe em português, na ordem da tela", () => {
  expect(describeFilters(NO_FILTERS)).toBe("");
  expect(describeFilters({ ...NO_FILTERS, gerencia: "JAMERSON", supervisor: "CLIMACO" })).toBe("Gerência: JAMERSON · Supervisor: CLIMACO");
  expect(describeFilters({ ...NO_FILTERS, supervisor: "CLIMACO" })).toBe("Supervisor: CLIMACO");
});

const frotaDe = (rows: Array<[string, string, string]>) => rows.map(([gerencia, coordenador, supervisor]) => ({ team: t(gerencia, coordenador, supervisor, "GSTC") }));

test("quem é coordenador não aparece na lista de supervisores, mesmo sendo supervisor do próprio carro", () => {
  const equipes = frotaDe([["G1", "AFONSO", "JORDEN"], ["G1", "AFONSO", "JORDEN"], ["G1", "AFONSO", "AFONSO"]]);
  expect(filterOptions(equipes, NO_FILTERS).supervisores).toEqual(["JORDEN"]);
});

test("gerente não aparece na lista de supervisores", () => {
  const equipes = frotaDe([["CESAR AUGUSTO", "PAULO", "HERMERSON"], ["CESAR AUGUSTO", "PAULO", "CESAR AUGUSTO"]]);
  expect(filterOptions(equipes, NO_FILTERS).supervisores).toEqual(["HERMERSON"]);
});

test("supervisor de muitos carros que aparece como coordenador em poucos continua supervisor", () => {
  const equipes = frotaDe([
    ["G1", "ANTONIO", "LUIS FILIPE"], ["G1", "ANTONIO", "LUIS FILIPE"], ["G1", "ANTONIO", "LUIS FILIPE"],
    ["G1", "ANTONIO", "LUIS FILIPE"], ["G2", "LUIS FILIPE", "OUTRO"]
  ]);
  expect(filterOptions(equipes, NO_FILTERS).supervisores).toEqual(["LUIS FILIPE", "OUTRO"]);
});

test("o papel é decidido pela frota toda, não só pelo recorte do filtro aberto", () => {
  const equipes = frotaDe([["G1", "X", "AFONSO"], ["G2", "AFONSO", "JORDEN"], ["G2", "AFONSO", "JORDEN"], ["G1", "X", "ANA"]]);
  expect(filterOptions(equipes, { ...NO_FILTERS, gerencia: "G1" }).supervisores).toEqual(["ANA"]);
});

const toda = [
  v("m1", t("JAMERSON", "AFONSO", "JORDEN", "GSTC"), 5, "MOTO"),
  v("p1", t("JAMERSON", "AFONSO", "JORDEN", "GSTC"), 5, "PICAPE LEVE"),
  v("p2", t("CESAR AUGUSTO", "LUIS", "RUI", "GERE"), 0, " picape leve "),
  v("k1", t("CESAR AUGUSTO", "LUIS", "RUI", "GERE"), 0, "MUNCK"),
  v("m2", undefined, 3, "MOTO"), // sem equipe cadastrada, mas com tipo na planilha de frota
  v("s1", t("JAMERSON", "PAULO", "ANA", "GOMAN"), 0, undefined) // sem tipo
];

test("filtro por tipo de veículo: só quem é do tipo, mesmo sem equipe cadastrada, sem diferenciar caixa nem espaços", () => {
  expect(applyTeamFilters(toda, { ...NO_FILTERS, tipoVeiculo: "MOTO" }).map((x) => x.id)).toEqual(["m1", "m2"]);
  expect(applyTeamFilters(toda, { ...NO_FILTERS, tipoVeiculo: "PICAPE LEVE" }).map((x) => x.id)).toEqual(["p1", "p2"]);
  expect(hasActiveFilters({ ...NO_FILTERS, tipoVeiculo: "MOTO" })).toBe(true);
});

test("o tipo se combina com gerência, coordenador e supervisor", () => {
  expect(applyTeamFilters(toda, { ...NO_FILTERS, gerencia: "JAMERSON", tipoVeiculo: "MOTO" }).map((x) => x.id)).toEqual(["m1"]);
  expect(applyTeamFilters(toda, { ...NO_FILTERS, supervisor: "RUI", tipoVeiculo: "MUNCK" }).map((x) => x.id)).toEqual(["k1"]);
  expect(applyTeamFilters(toda, { ...NO_FILTERS, gerencia: "JAMERSON", tipoVeiculo: "MUNCK" })).toEqual([]);
});

test("opções de tipo: sem repetir, em ordem, ignorando vazios, e só do que existe sob a equipe escolhida", () => {
  expect(filterOptions(toda, NO_FILTERS).tipos).toEqual(["MOTO", "MUNCK", "PICAPE LEVE"]);
  expect(filterOptions(toda, { ...NO_FILTERS, gerencia: "CESAR AUGUSTO" }).tipos).toEqual(["MUNCK", "PICAPE LEVE"]);
  // As opções de tipo não dependem do próprio tipo escolhido (senão sumiriam as outras para trocar).
  expect(filterOptions(toda, { ...NO_FILTERS, tipoVeiculo: "MOTO" }).tipos).toEqual(["MOTO", "MUNCK", "PICAPE LEVE"]);
});

test("normalizeFilters mantém o tipo que continua existindo e solta o que sumiu, sem mexer na equipe", () => {
  const o = filterOptions(toda, { ...NO_FILTERS, gerencia: "CESAR AUGUSTO" });
  expect(normalizeFilters({ ...NO_FILTERS, gerencia: "CESAR AUGUSTO", tipoVeiculo: "MUNCK" }, o)).toEqual({ ...NO_FILTERS, gerencia: "CESAR AUGUSTO", tipoVeiculo: "MUNCK" });
  expect(normalizeFilters({ ...NO_FILTERS, gerencia: "CESAR AUGUSTO", tipoVeiculo: "MOTO" }, o)).toEqual({ ...NO_FILTERS, gerencia: "CESAR AUGUSTO" });
  // Tipo guardado e hierarquia que caiu: a hierarquia limpa, o tipo vale se ainda existe.
  expect(normalizeFilters({ ...NO_FILTERS, gerencia: "SUMIU", tipoVeiculo: "MOTO" }, filterOptions(toda, NO_FILTERS))).toEqual({ ...NO_FILTERS, tipoVeiculo: "MOTO" });
});

test("o resumo dos filtros inclui o tipo, depois do supervisor", () => {
  expect(describeFilters({ ...NO_FILTERS, supervisor: "CLIMACO", tipoVeiculo: "MOTO" })).toBe("Supervisor: CLIMACO · Tipo: MOTO");
  expect(describeFilters({ ...NO_FILTERS, tipoVeiculo: "MUNCK" })).toBe("Tipo: MUNCK");
});
