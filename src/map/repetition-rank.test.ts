import { expect, test } from "bun:test";
import { longestStreak, rankRepetitions, type RepetitionApiRow, type RepetitionPair } from "./repetition-rank";

const pair = (from: string, to: string, shuttleKm: number, slept: RepetitionPair["slept"] = "base"): RepetitionPair => ({ from, to, shuttleKm, slept, sharedShare: 1, bed: null, area: null });
const row = (plate: string, pairs: RepetitionPair[]): RepetitionApiRow => ({ id: plate, plate, name: `${plate} · MA-TST`, days: 7, pairs });

test("a maior sequência de dias seguidos dá os dias da comparação", () => {
  expect(longestStreak(["2026-12-11", "2026-12-12", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"])).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]);
  expect(longestStreak([])).toEqual([]);
});

test("soma o deslocamento das trocas que contam e ordena por mais km", () => {
  const out = rankRepetitions(
    [
      row("PERTO11", [pair("2026-12-14", "2026-12-15", 60), pair("2026-12-15", "2026-12-16", 60)]),
      row("LONGE22", [pair("2026-12-14", "2026-12-15", 200)])
    ],
    30,
    { sort: "km" }
  );
  expect(out.map((entry) => [entry.row.plate, entry.totalKm, entry.nights, entry.averageKm])).toEqual([
    ["PERTO11", 120, 2, 60],
    ["LONGE22", 200, 1, 200]
  ].sort((a, b) => (b[1] as number) - (a[1] as number)));
  expect(out[0].row.plate).toBe("LONGE22");
});

test("noite em hotel e deslocamento abaixo do mínimo não contam; sem nada que conte, a equipe sai", () => {
  const out = rankRepetitions(
    [
      row("AAA1A11", [pair("2026-12-14", "2026-12-15", 90, "hotel"), pair("2026-12-15", "2026-12-16", 40, "other")]),
      row("BBB2B22", [pair("2026-12-14", "2026-12-15", 20)]),
      row("CCC3C33", [pair("2026-12-14", "2026-12-15", 90, "hotel")])
    ],
    30
  );
  expect(out.map((entry) => entry.row.plate)).toEqual(["AAA1A11"]);
  expect(out[0].nights).toBe(1);
  expect(out[0].totalKm).toBe(40);
});

test("subir o mínimo tira as equipes de deslocamento menor", () => {
  const rows = [row("AAA1A11", [pair("2026-12-14", "2026-12-15", 40)]), row("BBB2B22", [pair("2026-12-14", "2026-12-15", 120)])];
  expect(rankRepetitions(rows, 30)).toHaveLength(2);
  expect(rankRepetitions(rows, 80).map((entry) => entry.row.plate)).toEqual(["BBB2B22"]);
});

test("ordena por quantos dias a equipe foi, e só depois por km", () => {
  const rows = [
    row("POUCAS1", [pair("2026-12-14", "2026-12-15", 300)]),
    row("MUITAS2", [pair("2026-12-11", "2026-12-12", 50), pair("2026-12-12", "2026-12-13", 50), pair("2026-12-13", "2026-12-14", 50)]),
    row("MUITAS3", [pair("2026-12-11", "2026-12-12", 90), pair("2026-12-12", "2026-12-13", 90), pair("2026-12-13", "2026-12-14", 90)])
  ];
  expect(rankRepetitions(rows, 30, { sort: "days" }).map((entry) => entry.row.plate)).toEqual(["MUITAS3", "MUITAS2", "POUCAS1"]);
  expect(rankRepetitions(rows, 30, { sort: "km" }).map((entry) => entry.row.plate)).toEqual(["POUCAS1", "MUITAS3", "MUITAS2"]);
});

test("ordena pela maior sequência de dias seguidos", () => {
  const rows = [
    row("SOLTAS1", [pair("2026-12-11", "2026-12-12", 60), pair("2026-12-13", "2026-12-14", 60), pair("2026-12-15", "2026-12-16", 60)]),
    row("SEGUIDA", [pair("2026-12-13", "2026-12-14", 60), pair("2026-12-14", "2026-12-15", 60)])
  ];
  expect(rankRepetitions(rows, 30, { sort: "run" }).map((entry) => entry.row.plate)).toEqual(["SEGUIDA", "SOLTAS1"]);
});

test("só base: conta apenas as noites em que dormiu na base", () => {
  const rows = [row("MISTA11", [pair("2026-12-11", "2026-12-12", 60, "base"), pair("2026-12-12", "2026-12-13", 60, "other")]), row("OUTRO22", [pair("2026-12-11", "2026-12-12", 60, "other")])];
  const out = rankRepetitions(rows, 30, { slept: "base" });
  expect(out.map((entry) => [entry.row.plate, entry.nights])).toEqual([["MISTA11", 1]]);
});

test("sem opções, ordena por dias", () => {
  const rows = [row("UMA1111", [pair("2026-12-14", "2026-12-15", 500)]), row("DUAS222", [pair("2026-12-14", "2026-12-15", 40), pair("2026-12-15", "2026-12-16", 40)])];
  expect(rankRepetitions(rows, 30).map((entry) => entry.row.plate)).toEqual(["DUAS222", "UMA1111"]);
});

const at = (label: string) => ({ latitude: -4, longitude: -44, label });
const trip = (from: string, to: string, shuttleKm: number, bed: string, area: string, slept: RepetitionPair["slept"] = "base"): RepetitionPair => ({ ...pair(from, to, shuttleKm, slept), bed: at(bed), area: at(area) });

test("segunda, terça e quarta na mesma região: três dias, com a cidade sem o detalhe de distância", () => {
  const [entry] = rankRepetitions([row("A", [trip("2026-12-14", "2026-12-15", 60, "a 17 km de Bom Jardim", "a 8 km de Monção"), trip("2026-12-15", "2026-12-16", 90, "Base Santa Inês", "Monção")])], 50);
  expect(entry.regions.map(({ from, to, days, km }) => ({ from, to, days, km }))).toEqual([{ from: "Base Santa Inês", to: "Monção", days: ["2026-12-14", "2026-12-15", "2026-12-16"], km: 150 }]);
  expect(entry.days).toBe(3);
});

test("a ida conta mesmo quando a noite ficou fora do filtro, mas os km dela não", () => {
  const [entry] = rankRepetitions([row("A", [trip("2026-12-14", "2026-12-15", 90, "Bacabal", "Monção"), trip("2026-12-15", "2026-12-16", 10, "Hotel", "Monção", "hotel")])], 50);
  expect(entry.regions[0]).toMatchObject({ days: ["2026-12-14", "2026-12-15", "2026-12-16"], km: 90 });
});

test("voltou à mesma cidade depois de uma pausa: é a mesma região; outra cidade é outra; só hotel não aparece", () => {
  const [entry] = rankRepetitions([row("A", [
    trip("2026-12-07", "2026-12-08", 60, "Bacabal", "Monção"),
    trip("2026-12-10", "2026-12-11", 60, "Bacabal", "a 5 km de Monção"),
    trip("2026-12-13", "2026-12-14", 300, "Bacabal", "Codó"),
    trip("2026-12-16", "2026-12-17", 90, "Hotel", "Peritoró", "hotel")
  ])], 50);
  expect(entry.regions.map((region) => [region.to, region.days.length])).toEqual([["Monção", 4], ["Codó", 2]]);
  expect(entry.days).toBe(6);
});

test("dormiu e trabalhou em volta da mesma cidade; sem posição, a região não tem nome", () => {
  const [entry] = rankRepetitions([row("A", [trip("2026-12-14", "2026-12-15", 60, "Bacabal", "a 9 km de Bacabal")])], 50);
  expect(entry.regions[0]).toMatchObject({ from: null, to: "arredores de Bacabal" });
  expect(rankRepetitions([row("B", [pair("2026-12-14", "2026-12-15", 60)])], 50)[0].regions[0]).toMatchObject({ from: null, to: null });
});
