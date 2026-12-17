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
const v = (id: string, team?: ReturnType<typeof t>, km = 0) => ({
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
  team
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
  expect(applyTeamFilters(frota, { ...NO_FILTERS, gerencia: "JAMERSON", processo: "GOMAN" }).map((x) => x.id)).toEqual(["b"]);
  expect(hasActiveFilters({ ...NO_FILTERS, processo: "GERE" })).toBe(true);
});

test("opções em cascata", () => {
  expect(filterOptions(frota, NO_FILTERS).gerencias).toEqual(["CESAR AUGUSTO", "JAMERSON"]);
  const o = filterOptions(frota, { ...NO_FILTERS, gerencia: "JAMERSON" });
  expect(o.coordenadores).toEqual(["AFONSO", "PAULO"]);
  expect(o.supervisores).toEqual(["ANA", "JORDEN"]);
  expect(o.processos).toEqual(["GOMAN", "GSTC"]);
  expect(filterOptions(frota, { ...NO_FILTERS, gerencia: "JAMERSON", coordenador: "AFONSO" }).supervisores).toEqual(["JORDEN"]);
});

test("opções ignoram valores vazios", () => {
  const sem = [v("x", t("G", "C", "", "GSTC"))];
  expect(filterOptions(sem, NO_FILTERS).supervisores).toEqual([]);
});

test("normalizeFilters descarta seleção que deixou de existir", () => {
  const o = filterOptions(frota, { ...NO_FILTERS, gerencia: "JAMERSON" });
  expect(normalizeFilters({ gerencia: "JAMERSON", coordenador: "LUIS", supervisor: null, processo: null }, o).coordenador).toBeNull();
  expect(
    normalizeFilters({ gerencia: "SUMIU", coordenador: null, supervisor: null, processo: null }, filterOptions(frota, NO_FILTERS)).gerencia
  ).toBeNull();
});

test("normalizeFilters mantém o que continua válido e limpa os níveis abaixo do que caiu", () => {
  const o = filterOptions(frota, NO_FILTERS);
  const antigo = { gerencia: "SUMIU", coordenador: "AFONSO", supervisor: "JORDEN", processo: "GSTC" };
  expect(normalizeFilters(antigo, o)).toEqual(NO_FILTERS);
  const valido = { gerencia: "JAMERSON", coordenador: "AFONSO", supervisor: "JORDEN", processo: "GSTC" };
  expect(normalizeFilters(valido, filterOptions(frota, valido))).toEqual(valido);
});

test("countRodaram usa a regra de movimento do sistema", () => {
  expect(countRodaram(frota)).toEqual({ rodaram: 2, naoRodaram: 2 });
});

test("o filtro Tipo lista só os grupos do painel, não processos da frota (ADM, FROTA…)", () => {
  const frota = [t("N", "A", "S1", "GOMAN"), t("N", "A", "S1", "SPOT"), t("N", "A", "S1", "ADM"), t("N", "A", "S1", "FROTA")].map((team) => ({ team }));
  expect(filterOptions(frota, NO_FILTERS).processos).toEqual(["GOMAN", "SPOT"]);
});

test("resumo dos filtros de equipe em português, na ordem da tela", () => {
  expect(describeFilters(NO_FILTERS)).toBe("");
  expect(describeFilters({ ...NO_FILTERS, gerencia: "JAMERSON", processo: "GOMAN" })).toBe("Gerência: JAMERSON · Tipo: GOMAN");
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
