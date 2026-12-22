import { expect, test } from "bun:test";
import { longestRun, rankRepetitions, type RepetitionApiRow, type RepetitionPair } from "./repetition-rank";

const pair = (from: string, to: string, shuttleKm: number, slept: RepetitionPair["slept"] = "base"): RepetitionPair => ({ from, to, shuttleKm, slept, sharedShare: 1, bed: null, area: null });
const row = (plate: string, pairs: RepetitionPair[]): RepetitionApiRow => ({ id: plate, plate, name: `${plate} · MA-TST`, days: 7, pairs });

test("a maior sequência de trocas seguidas dá os dias da comparação", () => {
  expect(longestRun([pair("2026-12-11", "2026-12-12", 60), pair("2026-12-14", "2026-12-15", 60), pair("2026-12-15", "2026-12-16", 60), pair("2026-12-16", "2026-12-17", 60)])).toEqual([
    "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"
  ]);
  expect(longestRun([])).toEqual([]);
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

test("ordena por quantas noites a equipe voltou, e só depois por km", () => {
  const rows = [
    row("POUCAS1", [pair("2026-12-14", "2026-12-15", 300)]),
    row("MUITAS2", [pair("2026-12-11", "2026-12-12", 50), pair("2026-12-12", "2026-12-13", 50), pair("2026-12-13", "2026-12-14", 50)]),
    row("MUITAS3", [pair("2026-12-11", "2026-12-12", 90), pair("2026-12-12", "2026-12-13", 90), pair("2026-12-13", "2026-12-14", 90)])
  ];
  expect(rankRepetitions(rows, 30, { sort: "nights" }).map((entry) => entry.row.plate)).toEqual(["MUITAS3", "MUITAS2", "POUCAS1"]);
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

test("sem opções, ordena por noites", () => {
  const rows = [row("UMA1111", [pair("2026-12-14", "2026-12-15", 500)]), row("DUAS222", [pair("2026-12-14", "2026-12-15", 40), pair("2026-12-15", "2026-12-16", 40)])];
  expect(rankRepetitions(rows, 30).map((entry) => entry.row.plate)).toEqual(["DUAS222", "UMA1111"]);
});
